// Práctica 2 — boya con MQTT.
//
// - Lee los sensores de la boya (sensores.cpp, el mismo código del reto): MPU6050, brújula HMC5883L/QMC5883L y TDS.
// - Cada segundo publica las lecturas en JSON en  boya/sensores.
// - Se conecta al Mosquitto de la Raspberry con LAST WILL: si la boya se cae sin despedirse,
//   el broker publica "offline" en boya/estado por ella.
// - Escucha boya/led: la Raspberry (desde su terminal o con su análisis) le manda un estado y la boya
//   prende, apaga o hace parpadear el LED integrado (GPIO2). Lo confirma en boya/led/estado.
// - Escucha rasp/estado (el last will de la Pi) para saber si la Raspberry sigue viva.
// - Todo lo que pasa con el Wi-Fi y el MQTT se imprime en el monitor serial.
//
// Temas (topics):
//   boya/estado      boya -> todos   "online" / "offline" (retenido; "offline" lo pone el last will)
//   boya/sensores    boya -> Pi      JSON cada 1 s
//   boya/led         Pi   -> boya    "prender" / "apagar" / "parpadear"  (también on/off/1/0)
//   boya/led/estado  boya -> Pi      cómo quedó el LED: "prendido" / "apagado" / "parpadeando" (retenido)
//   rasp/estado      Pi   -> boya    "online" / "offline" (last will de la Pi)
//
// Comandos por el monitor serial (para la demo):
//   caer    corta la conexión de golpe, sin despedirse  -> el broker publica el last will
//   salir   se desconecta bien (DISCONNECT)              -> el last will NO se publica
#include <Arduino.h>
#include <WiFi.h>
#include <PubSubClient.h>
#include "soc/soc.h"
#include "soc/rtc_cntl_reg.h"
#include "secrets.h"
#include "sensores.h"

// ── Pines ───────────────────────────────────────────────────────────────────
#define PIN_SDA 21
#define PIN_SCL 22
#define PIN_TDS 34          // ADC1 (solo entrada); el ADC2 no sirve con el Wi-Fi prendido
#define PIN_LED 2           // LED azul integrado de la DevKit

// ── MQTT ────────────────────────────────────────────────────────────────────
#define T_ESTADO "boya/estado"
#define T_SENSORES "boya/sensores"
#define T_LED "boya/led"
#define T_LED_ESTADO "boya/led/estado"
#define T_RASP "rasp/estado"
#define KEEPALIVE_S 5         // el broker da a la boya por muerta tras 1.5 × 5 s sin saber de ella
#define PERIODO_SENSORES 1000 // ms

WiFiClient red;
PubSubClient mqtt(red);
String id_cliente;

enum ModoLed { LED_APAGADO, LED_PRENDIDO, LED_PARPADEANDO };
ModoLed modo_led = LED_APAGADO;
const char *NOMBRE_LED[] = {"apagado", "prendido", "parpadeando"};

// ── LED integrado ───────────────────────────────────────────────────────────
// Convierte el texto que manda la Pi en un modo del LED. Regresa false si no lo entiende.
bool interpretar_led(String txt, ModoLed &modo)
{
    txt.trim();
    txt.toLowerCase();
    if (txt == "prender" || txt == "on" || txt == "1") modo = LED_PRENDIDO;
    else if (txt == "apagar" || txt == "off" || txt == "0") modo = LED_APAGADO;
    else if (txt == "parpadear" || txt == "blink") modo = LED_PARPADEANDO;
    else return false;
    return true;
}

// Se llama en cada loop: aplica el modo al pin (el parpadeo cambia cada 250 ms)
void actualizar_led()
{
    bool encendido = modo_led == LED_PRENDIDO || (modo_led == LED_PARPADEANDO && (millis() / 250) % 2);
    digitalWrite(PIN_LED, encendido);
}

// ── Mensajes que llegan ─────────────────────────────────────────────────────
void al_recibir(char *tema, byte *datos, unsigned int len)
{
    String txt;
    for (unsigned int i = 0; i < len; i++) txt += (char)datos[i];
    Serial.printf("[MQTT] <- %s: %s\n", tema, txt.c_str());

    if (strcmp(tema, T_LED) == 0) {
        ModoLed modo;
        if (!interpretar_led(txt, modo)) {
            Serial.printf("[LED] no entiendo \"%s\" (usar prender / apagar / parpadear)\n", txt.c_str());
            return;
        }
        modo_led = modo;
        Serial.printf("[LED] GPIO%d -> %s\n", PIN_LED, NOMBRE_LED[modo]);
        mqtt.publish(T_LED_ESTADO, NOMBRE_LED[modo], true);
    } else if (strcmp(tema, T_RASP) == 0) {
        Serial.printf("[MQTT] la Raspberry esta %s%s\n", txt.c_str(),
                      txt == "offline" ? "  <- last will de la Pi" : "");
    }
}

// ── Wi-Fi ───────────────────────────────────────────────────────────────────
void conectar_wifi()
{
    Serial.printf("[WiFi] conectando a %s", WIFI_SSID);
    WiFi.mode(WIFI_STA);
    WiFi.setTxPower(WIFI_POWER_11dBm);   // menos pico de corriente (evita el brownout)
#ifdef WIFI_IDENTITY
    WiFi.begin(WIFI_SSID, WPA2_AUTH_PEAP, WIFI_IDENTITY, WIFI_USERNAME, WIFI_PASSWORD);
#else
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
#endif
    uint32_t t0 = millis();
    while (WiFi.status() != WL_CONNECTED && millis() - t0 < 30000) {
        delay(500);
        Serial.print(".");
    }
    if (WiFi.status() == WL_CONNECTED)
        Serial.printf("\n[WiFi] conectado  IP=%s  RSSI=%d dBm\n", WiFi.localIP().toString().c_str(), WiFi.RSSI());
    else
        Serial.println("\n[WiFi] no conecto, se reintenta");
}

// ── MQTT ────────────────────────────────────────────────────────────────────
// Traduce el código de PubSubClient::state() a texto
const char *texto_estado(int s)
{
    switch (s) {
    case -4: return "sin respuesta del broker (timeout)";
    case -3: return "se perdio la conexion";
    case -2: return "no se pudo abrir la conexion TCP (IP/puerto mal, broker apagado o red aislada)";
    case -1: return "desconectado";
    case 0: return "conectado";
    case 1: return "el broker no acepta la version del protocolo";
    case 2: return "el broker rechazo el id de cliente";
    case 3: return "broker no disponible";
    case 4: return "usuario/contrasena incorrectos";
    case 5: return "no autorizado";
    default: return "?";
    }
}

bool conectar_mqtt()
{
    Serial.printf("[MQTT] conectando a %s:%d como %s ...\n", MQTT_HOST, MQTT_PORT, id_cliente.c_str());
    // Last will: si la boya desaparece sin despedirse, el broker publica "offline" (retenido) en boya/estado
    bool ok = mqtt.connect(id_cliente.c_str(), nullptr, nullptr, T_ESTADO, 1, true, "offline");
    if (!ok) {
        Serial.printf("[MQTT] fallo: %d = %s\n", mqtt.state(), texto_estado(mqtt.state()));
        return false;
    }
    Serial.printf("[MQTT] conectado. Last will: \"%s\" = \"offline\" (retenido)\n", T_ESTADO);
    mqtt.publish(T_ESTADO, "online", true);
    mqtt.publish(T_LED_ESTADO, NOMBRE_LED[modo_led], true);
    mqtt.subscribe(T_LED, 1);
    mqtt.subscribe(T_RASP, 1);
    Serial.printf("[MQTT] -> %s: online   | suscrito a %s y %s\n", T_ESTADO, T_LED, T_RASP);
    return true;
}

// Mantiene Wi-Fi y MQTT arriba; reintenta cada 5 s sin trabar el loop
void mantener_conexion()
{
    static uint32_t ultimo_intento = 0;
    static bool estaba_conectado = false;

    if (mqtt.connected()) {
        estaba_conectado = true;
        mqtt.loop();
        return;
    }
    if (estaba_conectado) {
        estaba_conectado = false;
        Serial.printf("[MQTT] se cayo la conexion: %d = %s\n", mqtt.state(), texto_estado(mqtt.state()));
    }
    if (ultimo_intento && millis() - ultimo_intento < 5000) return;
    ultimo_intento = millis();
    if (WiFi.status() != WL_CONNECTED) {
        Serial.println("[WiFi] sin conexion");
        conectar_wifi();
        if (WiFi.status() != WL_CONNECTED) return;
    }
    conectar_mqtt();
}

// ── Sensores ────────────────────────────────────────────────────────────────
void publicar_sensores()
{
    static uint32_t seq = 0;
    // inclinación de la boya respecto a la vertical, con la gravedad que mide el acelerómetro
    float a = sqrtf(lect.ax * lect.ax + lect.ay * lect.ay + lect.az * lect.az);
    float incl = a > 0.1f ? acosf(constrain(lect.az / a, -1.0f, 1.0f)) * 180 / PI : 0;

    char json[320];
    snprintf(json, sizeof json,
             "{\"seq\":%lu,\"uptime_s\":%lu,\"rssi\":%d,"
             "\"imu_ok\":%s,\"mag_ok\":%s,\"tds_ok\":%s,"
             "\"rumbo\":%.1f,\"inclinacion\":%.1f,\"ax\":%.2f,\"ay\":%.2f,\"az\":%.2f,"
             "\"velocidad\":%.2f,\"distancia\":%.2f,\"tds\":%.0f,\"tds_mv\":%.0f,\"led\":\"%s\"}",
             (unsigned long)++seq, (unsigned long)(millis() / 1000), WiFi.RSSI(), lect.imu_ok ? "true" : "false",
             lect.mag_ok ? "true" : "false", lect.tds_ok ? "true" : "false", lect.rumbo_deg, incl, lect.ax, lect.ay,
             lect.az, lect.velocidad_ms, lect.distancia_m, lect.tds_ppm, lect.tds_mv, NOMBRE_LED[modo_led]);
    bool ok = mqtt.publish(T_SENSORES, json);
    Serial.printf("[MQTT] -> %s %s%s\n", T_SENSORES, ok ? "" : "(FALLO) ", json);
}

// ── Comandos por el monitor serial ──────────────────────────────────────────
void leer_serial()
{
    if (!Serial.available()) return;
    String cmd = Serial.readStringUntil('\n');
    cmd.trim();
    if (cmd == "caer") {
        Serial.println("[DEMO] cortando el socket sin DISCONNECT: el broker va a publicar el last will");
        red.stop();   // no se manda DISCONNECT: para el broker es una caída
    } else if (cmd == "salir") {
        Serial.println("[DEMO] desconexion limpia: el broker NO publica el last will");
        mqtt.publish(T_ESTADO, "offline (desconexion limpia)", true);
        mqtt.disconnect();
    } else if (cmd.length()) {
        Serial.println("comandos: caer | salir");
    }
}

void setup()
{
    WRITE_PERI_REG(RTC_CNTL_BROWN_OUT_REG, 0);   // estas placas disparan el brownout al prender el Wi-Fi
    Serial.begin(115200);
    Serial.setTimeout(50);
    delay(500);
    Serial.println("\n=== Practica 2: boya MQTT ===");

    pinMode(PIN_LED, OUTPUT);
    digitalWrite(PIN_LED, LOW);

    sensores_iniciar(PIN_SDA, PIN_SCL, PIN_TDS);

    conectar_wifi();
    id_cliente = "boya-" + WiFi.macAddress();   // id único por placa (con el Wi-Fi ya prendido)
    id_cliente.replace(":", "");
    mqtt.setServer(MQTT_HOST, MQTT_PORT);
    mqtt.setCallback(al_recibir);
    mqtt.setKeepAlive(KEEPALIVE_S);
    mqtt.setBufferSize(512);   // el JSON no cabe en los 256 bytes por defecto
    Serial.println("comandos por serial: caer (prueba el last will) | salir (desconexion limpia)");
}

void loop()
{
    sensores_actualizar();   // muestrea la IMU a 100 Hz y el TDS a 10 Hz
    mantener_conexion();
    leer_serial();
    actualizar_led();

    static uint32_t ultimo_envio = 0;
    if (mqtt.connected() && millis() - ultimo_envio >= PERIODO_SENSORES) {
        ultimo_envio = millis();
        publicar_sensores();
    }
}
