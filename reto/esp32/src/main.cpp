// Ductobot — boya: lee los sensores y manda un PaqueteBoya a la tablet por ESP-NOW cada 500 ms.
//
// Mientras un sensor no esté conectado, su valor se simula y se marca en PaqueteBoya::simulado,
// para que la tablet, la Pi y la web sepan que ese dato no es real.
// Al arrancar se escanea el bus I2C y se imprime qué encontró (sirve para saber qué IMU está cableada).
#include <Arduino.h>
#include <WiFi.h>
#include <Wire.h>
#include <esp_now.h>
#include <esp_wifi.h>
#include "paquete_boya.h"

#define PERIODO_MS 500
#define PIN_SDA 21
#define PIN_SCL 22
#define PIN_TDS 34          // ADC1 (solo entrada); el ADC2 no sirve con el radio prendido
#define PIN_LUZ 2           // por ahora el LED azul de la DevKit; después el MOSFET de la luz
#define TDS_CONECTADO 0     // 1 = leer la sonda TDS en PIN_TDS
#define TDS_ALARMA 900      // ppm

static const uint8_t BROADCAST[6] = {0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF};
static PaqueteBoya p = {};
static float distancia = 0;
static volatile bool pedir_reinicio = false;

// ── I2C: qué hay conectado ──────────────────────────────────────────────────
static const char *que_es(uint8_t dir)
{
    switch (dir) {
    case 0x0C: return "AK8963 (magnetometro del MPU9250)";
    case 0x0D: return "QMC5883L (magnetometro)";
    case 0x1E: return "HMC5883L (magnetometro)";
    case 0x28: case 0x29: return "BNO055 (IMU 9 ejes)";
    case 0x68: case 0x69: return "MPU6050 / MPU9250 / ICM-20948 (acelerometro + giroscopio)";
    case 0x76: case 0x77: return "BMP280 / BME280 (presion)";
    default: return "desconocido";
    }
}

static int escanear_i2c()
{
    Wire.begin(PIN_SDA, PIN_SCL);
    int n = 0;
    Serial.printf("i2c: escaneando SDA=%d SCL=%d\n", PIN_SDA, PIN_SCL);
    for (uint8_t dir = 1; dir < 127; dir++) {
        Wire.beginTransmission(dir);
        if (Wire.endTransmission() == 0) {
            Serial.printf("i2c: 0x%02X  %s\n", dir, que_es(dir));
            n++;
        }
    }
    if (!n) Serial.println("i2c: no hay nada conectado");
    return n;
}

// ── ESP-NOW ─────────────────────────────────────────────────────────────────
static void al_recibir(const esp_now_recv_info_t *info, const uint8_t *datos, int len)
{
    if (len != sizeof(ComandoBoya)) return;
    ComandoBoya c;
    memcpy(&c, datos, sizeof c);
    if (c.magia != MAGIA_DUCTOBOT) return;
    if (c.tipo == CMD_LUZ) {
        p.luz = c.valor ? 1 : 0;
        digitalWrite(PIN_LUZ, p.luz);
    } else if (c.tipo == CMD_REINICIAR_DISTANCIA) {
        pedir_reinicio = true;
    }
}

static void iniciar_espnow()
{
    WiFi.mode(WIFI_STA);
    WiFi.disconnect();
    esp_wifi_set_channel(CANAL_ESPNOW, WIFI_SECOND_CHAN_NONE);
    if (esp_now_init() != ESP_OK) {
        Serial.println("espnow: no inicio");
        return;
    }
    esp_now_peer_info_t peer = {};
    memcpy(peer.peer_addr, BROADCAST, 6);
    peer.channel = CANAL_ESPNOW;
    peer.ifidx = WIFI_IF_STA;
    esp_now_add_peer(&peer);
    esp_now_register_recv_cb(al_recibir);
    uint8_t mac[6];
    esp_wifi_get_mac(WIFI_IF_STA, mac);
    Serial.printf("espnow: listo en canal %d, MAC de la boya %02X:%02X:%02X:%02X:%02X:%02X\n", CANAL_ESPNOW, mac[0],
                  mac[1], mac[2], mac[3], mac[4], mac[5]);
}

// ── Sensores ────────────────────────────────────────────────────────────────
// Movimiento simulado (falta la IMU): avanza ~0.3 m/s y el rumbo oscila alrededor del este
static void simular_movimiento(float dt)
{
    uint32_t t = millis();
    p.velocidad_ms = 0.3f + 0.08f * sinf(t / 2500.0f);
    distancia += p.velocidad_ms * dt;
    p.rumbo_deg = fmodf(90 + 35 * sinf(t / 7000.0f) + 360, 360);
    p.simulado |= SIM_MOVIMIENTO;
}

static float leer_tds()
{
#if TDS_CONECTADO
    // Sonda TDS analógica (tipo DFRobot): voltaje → ppm con la curva del fabricante, sin compensar temperatura
    float v = analogReadMilliVolts(PIN_TDS) / 1000.0f;
    return (133.42f * v * v * v - 255.86f * v * v + 857.39f * v) * 0.5f;
#else
    // Simulada: agua normal ~250 ppm con una zona sucia entre 6 y 9 m de cada vuelta de 15 m
    float d = fmodf(distancia, 15);
    float tds = 250 + 40 * sinf(d * 0.8f) + random(-15, 15);
    if (d > 6 && d < 9) tds += 750 * sinf((d - 6) / 3 * PI);
    p.simulado |= SIM_TDS;
    return tds;
#endif
}

void setup()
{
    Serial.begin(115200);
    delay(200);
    Serial.println("\n=== Ductobot boya ===");
    pinMode(PIN_LUZ, OUTPUT);
    digitalWrite(PIN_LUZ, LOW);
    escanear_i2c();
    iniciar_espnow();
    p.magia = MAGIA_DUCTOBOT;
    p.version = VERSION_PAQUETE;
    p.temp_agua_c = NAN;
}

void loop()
{
    static uint32_t anterior = millis(), ultimo_log = 0;
    uint32_t ahora = millis();
    if (ahora - anterior < PERIODO_MS) {
        delay(5);
        return;
    }
    float dt = (ahora - anterior) / 1000.0f;
    anterior = ahora;

    if (pedir_reinicio) {
        pedir_reinicio = false;
        distancia = 0;
        Serial.println("distancia reiniciada");
    }
    p.simulado = 0;
    simular_movimiento(dt);
    p.distancia_m = distancia;
    p.tds_ppm = leer_tds();
    p.alarma = p.tds_ppm > TDS_ALARMA;
    p.seq++;
    p.uptime_ms = ahora;
    esp_now_send(BROADCAST, (const uint8_t *)&p, sizeof p);

    if (ahora - ultimo_log >= 2000) {
        ultimo_log = ahora;
        Serial.printf("seq=%lu dist=%.2f m vel=%.2f rumbo=%.0f tds=%.0f alarma=%d luz=%d sim=0x%02X\n",
                      (unsigned long)p.seq, p.distancia_m, p.velocidad_ms, p.rumbo_deg, p.tds_ppm, p.alarma,
                      p.luz, p.simulado);
    }
}
