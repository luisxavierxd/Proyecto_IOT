#include <Arduino.h>
#include "soc/soc.h"
#include "soc/rtc_cntl_reg.h"
#include "secrets.h"   // BLYNK_TEMPLATE_ID / AUTH_TOKEN deben ir antes de Blynk

// ===== Blynk =====
#define BLYNK_TIMEOUT_MS    10000UL
#define BLYNK_PRINT Serial

#define USE_SSL 0     // 0 = puerto 80 | 1 = SSL 443 (si sale "Login timeout")

#include <WiFi.h>
#include <HTTPClient.h>
#if USE_SSL
  #include <BlynkSimpleEsp32_SSL.h>
  const uint16_t BLYNK_PORT_USE = 443;
#else
  #include <BlynkSimpleEsp32.h>
  const uint16_t BLYNK_PORT_USE = 80;
#endif

// ===== WiFi Enterprise: red Tec =====
const char ssid[]     = WIFI_SSID;
const char identity[] = WIFI_IDENTITY;
const char username[] = WIFI_USERNAME;
const char password[] = WIFI_PASSWORD;

// ===== Pines =====
// OJO: en ESP32 los GPIO 34-39 son SOLO entrada (sin salida ni pull-up interno)
const int LED_PIN    = 2;    // LED integrado de la placa
const int BUTTON_PIN = 34;   // GPIO34 ── botón ── GND, requiere pull-up externa 10 kΩ a 3V3

BlynkTimer timer;
int lastBtn = HIGH;

// ---------- Conexión WiFi Enterprise ----------
bool connectWiFi() {
  WiFi.mode(WIFI_STA);
  WiFi.setTxPower(WIFI_POWER_11dBm);   // menos pico de corriente (placa con brownout)
  WiFi.begin(ssid, WPA2_AUTH_PEAP, identity, username, password); // o WPA2_AUTH_TTLS
  Serial.print("WiFi status:");
  unsigned long t0 = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - t0 < 30000) {
    delay(500);
    Serial.printf(" %d", WiFi.status());
  }
  Serial.printf("\nIP: %s  RSSI: %d dBm\n",
                WiFi.localIP().toString().c_str(), WiFi.RSSI());
  return WiFi.status() == WL_CONNECTED;
}

int v2State = 0;

// ---------- Mandar un valor al dispositivo de la otra placa (HTTP API) ----------
void pushToPeer(const char* pin, int value) {
  HTTPClient http;
  String url = String("http://ny3.blynk.cloud/external/api/update?token=") +
               PEER_AUTH_TOKEN + "&" + pin + "=" + value;
  http.begin(url);
  int code = http.GET();
  http.end();
  Serial.printf("-> peer %s=%d (HTTP %d)\n", pin, value, code);
}

// ---------- Parte A: V1 (botón de la ESP32 #1) → LED físico ----------
BLYNK_CONNECTED() {
  Blynk.syncVirtual(V1, V2);
  Blynk.virtualWrite(V3, "ESP32 #2 online");
}

BLYNK_WRITE(V1) {
  int v = constrain(param.asInt(), 0, 255);
  ledcWrite(LED_PIN, v <= 1 ? v * 255 : v);   // switch 0/1 → apagado/encendido; slider → PWM
  Serial.printf("V1 = %d -> LED\n", v);
}

BLYNK_WRITE(V2) {
  v2State = param.asInt() ? 1 : 0;   // mantener sincronizado si se cambia desde la app
}

// ---------- Parte B: Botón físico → V2 (toggle) aquí y en la ESP32 #1 + V3 ----------
void readButton() {
  int s = digitalRead(BUTTON_PIN);
  if (s != lastBtn) {
    lastBtn = s;
    if (s == LOW) {                  // flanco de bajada = presionado
      v2State = !v2State;
      if (Blynk.connected()) Blynk.virtualWrite(V2, v2State);
      pushToPeer("V2", v2State);     // la ESP32 #1 prende su LED con V2
    }
    const char* msg = (s == LOW) ? "Boton PRESIONADO" : "Boton libre";
    if (Blynk.connected()) Blynk.virtualWrite(V3, msg);
    Serial.printf("%s  (V2 = %d)\n", msg, v2State);
  }
}

// ---------- Reconexión WiFi si se cae ----------
void checkWiFi() {
  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("WiFi perdido, reconectando...");
    connectWiFi();
  }
}

void setup() {
  // Esta placa dispara el brownout al encender WiFi aunque el cable/puerto estén bien
  WRITE_PERI_REG(RTC_CNTL_BROWN_OUT_REG, 0);
  Serial.begin(115200);
  delay(1000);
  Serial.println("\n=== INICIO ===");
  pinMode(BUTTON_PIN, INPUT);   // GPIO34 no soporta INPUT_PULLUP
  ledcAttach(LED_PIN, 5000, 8);

  connectWiFi();

  Blynk.config(BLYNK_AUTH_TOKEN, "ny3.blynk.cloud", BLYNK_PORT_USE);
  Serial.println(Blynk.connect(30000) ? "Blynk OK" : "Blynk FALLO (reintenta solo)");

  timer.setInterval(50L, readButton);
  timer.setInterval(10000L, checkWiFi);
}

void loop() {
  Blynk.run();
  timer.run();
}
