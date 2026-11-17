// Ductobot — boya: lee los sensores y manda un PaqueteBoya a la tablet por ESP-NOW cada 500 ms.
//
// Sensores (sensores.cpp): MPU6050 + HMC5883L/QMC5883L por I2C y sonda TDS analógica.
// Si un sensor no contesta al arrancar, su valor se simula y se marca en PaqueteBoya::simulado,
// para que la tablet, la Pi y la web sepan que ese dato no es real.
// Al arrancar se escanea el bus I2C y se imprime qué encontró y en qué nivel están SDA y SCL.
#include <Arduino.h>
#include <WiFi.h>
#include <Wire.h>
#include <esp_now.h>
#include <esp_wifi.h>
#include "paquete_boya.h"
#include "sensores.h"

#define PERIODO_MS 500
#define PIN_SDA 21
#define PIN_SCL 22
#define PIN_TDS 34          // ADC1 (solo entrada); el ADC2 no sirve con el radio prendido
#define PIN_LED_ENLACE 2    // LED azul de la DevKit: prendido = la tablet está recibiendo a la boya
#define PIN_LUZ -1          // MOSFET de la luz (todavía no hay): por ahora solo se guarda el estado
#define LATIDO_TIMEOUT_MS 3000   // sin latido de la tablet en este tiempo = sin enlace
#define TDS_CONECTADO 1     // 0 = simular el TDS (sin sonda)
#define TDS_ALARMA 900      // ppm

static const uint8_t BROADCAST[6] = {0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF};
static PaqueteBoya p = {};
static float distancia_sim = 0;
static volatile bool pedir_reinicio = false;
static volatile uint32_t ultimo_latido = 0;   // millis() del último CMD_LATIDO (0 = nunca)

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

static int escanear_i2c(int sda, int scl)
{
    // Con el bus libre, SDA y SCL están en 1 (los módulos traen resistencias pull-up). Un 0 = cable a GND o módulo trabado
    pinMode(sda, INPUT);
    pinMode(scl, INPUT);
    delay(2);
    Serial.printf("i2c: niveles en reposo SDA(%d)=%d SCL(%d)=%d\n", sda, digitalRead(sda), scl, digitalRead(scl));

    Wire.begin(sda, scl, 100000);
    Wire.setTimeOut(10);
    int n = 0;
    for (uint8_t dir = 1; dir < 127; dir++) {
        Wire.beginTransmission(dir);
        if (Wire.endTransmission() == 0) {
            Serial.printf("i2c: 0x%02X  %s\n", dir, que_es(dir));
            n++;
        }
    }
    if (!n) Serial.printf("i2c: nada con SDA=%d SCL=%d\n", sda, scl);
    Wire.end();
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
        if (PIN_LUZ >= 0) digitalWrite(PIN_LUZ, p.luz);
    } else if (c.tipo == CMD_REINICIAR_DISTANCIA) {
        pedir_reinicio = true;
    } else if (c.tipo == CMD_LATIDO) {
        ultimo_latido = millis();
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

// ── Valores simulados (solo para el sensor que falte) ───────────────────────
static void simular_movimiento(float dt)
{
    uint32_t t = millis();
    p.velocidad_ms = 0.3f + 0.08f * sinf(t / 2500.0f);
    distancia_sim += p.velocidad_ms * dt;
    p.distancia_m = distancia_sim;
    if (!lect.mag_ok) p.rumbo_deg = fmodf(90 + 35 * sinf(t / 7000.0f) + 360, 360);
}

static float simular_tds(float distancia)
{
    // agua normal ~250 ppm con una zona sucia entre 6 y 9 m de cada 15 m
    float d = fmodf(distancia, 15);
    float tds = 250 + 40 * sinf(d * 0.8f) + random(-15, 15);
    if (d > 6 && d < 9) tds += 750 * sinf((d - 6) / 3 * PI);
    return tds;
}

void setup()
{
    Serial.begin(115200);
    delay(200);
    Serial.println("\n=== Ductobot boya ===");
    pinMode(PIN_LED_ENLACE, OUTPUT);
    digitalWrite(PIN_LED_ENLACE, HIGH);   // prendido mientras arranca: si se queda prendido, se trabó en setup()
    if (PIN_LUZ >= 0) {
        pinMode(PIN_LUZ, OUTPUT);
        digitalWrite(PIN_LUZ, LOW);
    }
    if (!escanear_i2c(PIN_SDA, PIN_SCL) && escanear_i2c(PIN_SCL, PIN_SDA))
        Serial.println("i2c: >>> SDA y SCL estan CRUZADOS: intercambiar los cables 21 y 22");
    sensores_iniciar(PIN_SDA, PIN_SCL, TDS_CONECTADO ? PIN_TDS : -1);
    iniciar_espnow();
    p.magia = MAGIA_DUCTOBOT;
    p.version = VERSION_PAQUETE;
    p.temp_agua_c = NAN;
}

void loop()
{
    static uint32_t anterior = millis(), ultimo_log = 0;
    sensores_actualizar();
    uint32_t ahora = millis();
    uint32_t latido = ultimo_latido;
    digitalWrite(PIN_LED_ENLACE, latido && ahora - latido < LATIDO_TIMEOUT_MS);
    if (ahora - anterior < PERIODO_MS) {
        delay(1);
        return;
    }
    float dt = (ahora - anterior) / 1000.0f;
    anterior = ahora;

    if (pedir_reinicio) {
        pedir_reinicio = false;
        sensores_reiniciar_distancia();
        distancia_sim = 0;
        Serial.println("distancia reiniciada");
    }

    p.simulado = 0;
    if (lect.imu_ok) {
        p.distancia_m = lect.distancia_m;
        p.velocidad_ms = lect.velocidad_ms;
    } else {
        simular_movimiento(dt);
        p.simulado |= SIM_MOVIMIENTO;
    }
    if (lect.mag_ok) p.rumbo_deg = lect.rumbo_deg;
    else p.simulado |= SIM_MOVIMIENTO;
    if (lect.tds_ok) {
        p.tds_ppm = lect.tds_ppm;
    } else {
        p.tds_ppm = simular_tds(p.distancia_m);
        p.simulado |= SIM_TDS;
    }
    p.alarma = p.tds_ppm > TDS_ALARMA;
    p.seq++;
    p.uptime_ms = ahora;
    esp_now_send(BROADCAST, (const uint8_t *)&p, sizeof p);

    if (ahora - ultimo_log >= 2000) {
        ultimo_log = ahora;
        Serial.printf("seq=%lu dist=%.2f m vel=%.2f rumbo=%.0f%s tds=%.0f ppm (%.0f mV) a=%.2f,%.2f,%.2f g luz=%d sim=0x%02X enlace=%d quieta=%d\n",
                      (unsigned long)p.seq, p.distancia_m, p.velocidad_ms, p.rumbo_deg,
                      lect.mag_ok && !lect.mag_calibrado ? " (sin calibrar)" : "", p.tds_ppm, lect.tds_mv, lect.ax,
                      lect.ay, lect.az, p.luz, p.simulado, digitalRead(PIN_LED_ENLACE), lect.quieta);
    }
}
