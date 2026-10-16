#include <Arduino.h>
#include "soc/soc.h"
#include "soc/rtc_cntl_reg.h"
#include "secrets.h"   // BLYNK_TEMPLATE_ID / AUTH_TOKEN deben ir antes de Blynk

// ===== Blynk =====
#define BLYNK_TIMEOUT_MS    10000UL
#define BLYNK_PRINT Serial

#define USE_SSL 0     // 0 = puerto 80 | 1 = SSL 443 (si sale "Login timeout")

#include <WiFi.h>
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
const int LED_PIN    = 2;    // LED integrado de la placa (PWM)
// OJO: en ESP32 los GPIO 34-39 son SOLO entrada (sin salida ni pull-up interno)
const int BUTTON_PIN = 34;   // GPIO34 ── botón ── GND, requiere pull-up externa 10 kΩ a 3V3

// ===== Datastreams (un solo dispositivo Blynk, compartido con la Raspberry) =====
// V1 Slider 0-255   app → ESP32 (PWM)  y la Raspberry lo lee para su LED
// V2 LED virtual    ESP32 → app (botón físico lo prende/apaga)
// V3 Texto          ESP32 → app (estado del botón)
// V4 Contador       Raspberry → app y → ESP32
// V5 Switch 0/1     app / botón ESP32 → Raspberry (LED GPIO18)
// V6 Switch 0/1     botón Raspberry (GPIO14) / app → LED de la ESP32 encendido/apagado

BlynkTimer timer;
int lastBtn = HIGH;
int ledVirtual = 0;
int pwmValue = 0;   // V1
int espLedOn = 1;   // V6
int raspLed = 0;    // V5

void applyLed() {
  ledcWrite(LED_PIN, espLedOn ? pwmValue : 0);
}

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

// ---------- Parte A: Slider V1 → PWM del LED ----------
BLYNK_CONNECTED() {
  Blynk.syncVirtual(V1, V2, V5, V6);
  Blynk.virtualWrite(V3, "ESP32 online");
}

BLYNK_WRITE(V1) {
  pwmValue = constrain(param.asInt(), 0, 255);
  applyLed();
  Serial.printf("Slider V1 = %d -> PWM\n", pwmValue);
}

// ---------- Raspberry → ESP32: el botón GPIO14 de la RPi alterna V6 ----------
BLYNK_WRITE(V6) {
  espLedOn = param.asInt() ? 1 : 0;
  applyLed();
  Serial.printf("V6 = %d -> LED ESP32 %s\n", espLedOn, espLedOn ? "ON" : "OFF");
}

BLYNK_WRITE(V5) {
  raspLed = param.asInt() ? 1 : 0;   // seguir el switch de la app para que el toggle no se desfase
}

BLYNK_WRITE(V2) {
  ledVirtual = param.asInt() ? 255 : 0;   // mantener sincronizado al reconectar
}

// ---------- Raspberry → ESP32: contador V4 ----------
BLYNK_WRITE(V4) {
  Serial.printf("Contador de la Raspberry (V4) = %d\n", param.asInt());
}

// ---------- Parte B: Botón físico → LED virtual V2 + LED de la Raspberry V5 (toggle) + texto V3 ----------
void readButton() {
  int s = digitalRead(BUTTON_PIN);
  if (s != lastBtn) {
    lastBtn = s;
    if (s == LOW) {                  // flanco de bajada = presionado
      ledVirtual = ledVirtual ? 0 : 255;
      raspLed = !raspLed;
      if (Blynk.connected()) {
        Blynk.virtualWrite(V2, ledVirtual);
        Blynk.virtualWrite(V5, raspLed);   // la Raspberry lo lee por HTTP
      }
    }
    const char* msg = (s == LOW) ? "Boton PRESIONADO" : "Boton libre";
    if (Blynk.connected()) Blynk.virtualWrite(V3, msg);
    Serial.printf("%s  (V2 = %d, V5 = %d)\n", msg, ledVirtual, raspLed);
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
