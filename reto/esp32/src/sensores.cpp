// Sensores de la boya. Se leen los registros directo con Wire (sin librerías) para que se vea qué hace cada uno.
//
// Orientación: los dos módulos van con su eje X hacia el frente de la boya y Z hacia arriba.
// Si el rumbo gira al revés de la brújula del celular, poner RUMBO_INVERTIDO 1.
//
// Distancia: se integra la aceleración hacia el frente (eje X) sin la gravedad. Eso acumula error rápido,
// así que la velocidad se regresa a 0 cuando la boya está quieta (ZUPT) y además se frena poco a poco.
// "Quieta" = aceleración sin gravedad y giro pequeños (promediados) durante 0.4 s. El giroscopio del MPU6050
// tiene un sesgo de unos 3 °/s aunque no se mueva: se mide al arrancar (la boya tiene que estar quieta el
// primer segundo) y se sigue ajustando mientras está quieta; sin eso nunca se detectaba quieta y la
// distancia crecía sola (~13 m en 6 min sobre la mesa).
// Sirve para la demo; el error real se mide en el banco (issue FW-2).
#include <Wire.h>
#include <Preferences.h>
#include <algorithm>
#include "sensores.h"

#define RUMBO_INVERTIDO 0
#define DECLINACION_DEG 0        // declinación magnética del lugar (en CDMX ~ +4°); 0 = norte magnético
#define G 9.80665f
#define TDS_K 1.0f               // calibración del TDS contra un medidor comercial (docs/pruebas/tds.md): ppm × TDS_K

#define MPU 0x68
#define HMC 0x1E
#define QMC 0x0D

Lecturas lect;
static int pin_tds = -1;
static uint8_t mag_dir = 0;          // HMC o QMC, el que conteste
static Preferences prefs;

// Magnetómetro: offset por "hard iron" (imanes y metal fijos a la boya) con el mínimo y máximo de cada eje
static float mag_min[3] = {1e9, 1e9, 1e9}, mag_max[3] = {-1e9, -1e9, -1e9}, mag_off[3] = {0, 0, 0};
#define SPAN_CALIBRADO 300            // cuentas que debe abarcar X e Y (girar la boya una vuelta completa)

// Odometría
static float grav[3] = {0, 0, 1};    // gravedad estimada (filtro pasa bajas), en g
static float velocidad = 0, distancia = 0;
static uint32_t quieto_desde = 0;
static float giro_sesgo[3] = {0, 0, 0};   // °/s que marca el giroscopio quieto
static float lin_prom = 0, giro_prom = 0; // promedios móviles (~0.2 s) para decidir si está quieta
#define QUIETO_LIN 0.08f                   // m/s²
#define QUIETO_GIRO 1.5f                   // °/s, ya sin el sesgo
#define QUIETO_MS 400

// ── I2C ─────────────────────────────────────────────────────────────────────
static bool escribir(uint8_t dir, uint8_t reg, uint8_t val)
{
    Wire.beginTransmission(dir);
    Wire.write(reg);
    Wire.write(val);
    return Wire.endTransmission() == 0;
}

static bool leer(uint8_t dir, uint8_t reg, uint8_t *buf, uint8_t n)
{
    Wire.beginTransmission(dir);
    Wire.write(reg);
    if (Wire.endTransmission(false) != 0) return false;
    if (Wire.requestFrom(dir, n) != n) return false;
    for (uint8_t i = 0; i < n; i++) buf[i] = Wire.read();
    return true;
}

static bool contesta(uint8_t dir)
{
    Wire.beginTransmission(dir);
    return Wire.endTransmission() == 0;
}

// ── MPU6050 ─────────────────────────────────────────────────────────────────
static bool mpu_iniciar()
{
    if (!contesta(MPU)) return false;
    escribir(MPU, 0x6B, 0x00);   // salir de sleep, reloj interno
    delay(50);
    escribir(MPU, 0x1A, 0x03);   // filtro digital ~44 Hz
    escribir(MPU, 0x1B, 0x00);   // giroscopio ±250 °/s
    escribir(MPU, 0x1C, 0x00);   // acelerómetro ±2 g
    escribir(MPU, 0x6A, 0x00);   // sin I2C maestro propio...
    escribir(MPU, 0x37, 0x02);   // ...y bypass: así se ve el magnetómetro si está detrás del MPU (placas GY-87)
    return true;
}

static bool mpu_leer(float a[3], float g[3])
{
    uint8_t b[14];
    if (!leer(MPU, 0x3B, b, 14)) return false;
    for (int i = 0; i < 3; i++) {
        a[i] = (int16_t)(b[i * 2] << 8 | b[i * 2 + 1]) / 16384.0f;        // g
        g[i] = (int16_t)(b[8 + i * 2] << 8 | b[9 + i * 2]) / 131.0f;      // °/s
    }
    return true;
}

// ── HMC5883L / QMC5883L ─────────────────────────────────────────────────────
// Muchos módulos vendidos como "HMC5883L" traen en realidad un QMC5883L (otra dirección y otros registros)
static bool mag_iniciar()
{
    if (contesta(HMC)) {
        mag_dir = HMC;
        escribir(HMC, 0x00, 0x70);   // 8 promedios, 15 Hz
        escribir(HMC, 0x01, 0x20);   // ganancia ±1.3 Ga
        escribir(HMC, 0x02, 0x00);   // medición continua
        Serial.println("mag: HMC5883L en 0x1E");
    } else if (contesta(QMC)) {
        mag_dir = QMC;
        escribir(QMC, 0x0B, 0x01);
        escribir(QMC, 0x09, 0x1D);   // continuo, 200 Hz, ±8 G, sobremuestreo 512
        Serial.println("mag: QMC5883L en 0x0D (el modulo dice HMC5883L pero trae el chip QMC)");
    } else {
        return false;
    }
    prefs.begin("boya");
    if (prefs.isKey("mag_off")) {
        prefs.getBytes("mag_off", mag_off, sizeof mag_off);
        lect.mag_calibrado = true;
        Serial.printf("mag: calibracion guardada  off=%.0f %.0f %.0f\n", mag_off[0], mag_off[1], mag_off[2]);
    } else {
        Serial.println("mag: sin calibrar: girar la boya una vuelta completa, despacio y plana");
    }
    return true;
}

static bool mag_leer(float m[3])
{
    uint8_t b[6];
    if (mag_dir == HMC) {
        if (!leer(HMC, 0x03, b, 6)) return false;           // orden X, Z, Y, big endian
        m[0] = (int16_t)(b[0] << 8 | b[1]);
        m[2] = (int16_t)(b[2] << 8 | b[3]);
        m[1] = (int16_t)(b[4] << 8 | b[5]);
    } else {
        if (!leer(QMC, 0x00, b, 6)) return false;           // orden X, Y, Z, little endian
        for (int i = 0; i < 3; i++) m[i] = (int16_t)(b[i * 2 + 1] << 8 | b[i * 2]);
    }
    return true;
}

static void mag_calibrar(const float m[3])
{
    for (int i = 0; i < 3; i++) {
        mag_min[i] = min(mag_min[i], m[i]);
        mag_max[i] = max(mag_max[i], m[i]);
    }
    bool span_ok = mag_max[0] - mag_min[0] > SPAN_CALIBRADO && mag_max[1] - mag_min[1] > SPAN_CALIBRADO;
    if (!span_ok) return;
    for (int i = 0; i < 3; i++) mag_off[i] = (mag_max[i] + mag_min[i]) / 2;
    static uint32_t ultimo_guardado = 0;
    if (!lect.mag_calibrado || millis() - ultimo_guardado > 30000) {   // no gastar la flash a cada rato
        ultimo_guardado = millis();
        prefs.putBytes("mag_off", mag_off, sizeof mag_off);
        if (!lect.mag_calibrado) Serial.printf("mag: calibrado  off=%.0f %.0f %.0f\n", mag_off[0], mag_off[1], mag_off[2]);
        lect.mag_calibrado = true;
    }
}

// Rumbo compensado por inclinación (la boya se mece)
static float rumbo(const float m_crudo[3], const float g[3])
{
    float m[3] = {m_crudo[0] - mag_off[0], m_crudo[1] - mag_off[1], m_crudo[2] - mag_off[2]};
    float roll = atan2f(g[1], g[2]);
    float pitch = atan2f(-g[0], sqrtf(g[1] * g[1] + g[2] * g[2]));
    float xh = m[0] * cosf(pitch) + m[2] * sinf(pitch);
    float yh = m[0] * sinf(roll) * sinf(pitch) + m[1] * cosf(roll) - m[2] * sinf(roll) * cosf(pitch);
    float r = atan2f(-yh, xh) * 180 / PI;
    if (RUMBO_INVERTIDO) r = -r;
    r += DECLINACION_DEG;
    return fmodf(r + 720, 360);
}

// ── TDS (sonda analógica "TDS Meter v1.0") ──────────────────────────────────
static float tds_desde_mv(float mv, float temp_c)
{
    float v = mv / 1000.0f / (1.0f + 0.02f * (temp_c - 25.0f));   // compensación a 25 °C
    float ppm = (133.42f * v * v * v - 255.86f * v * v + 857.39f * v) * 0.5f;
    return max(ppm * TDS_K, 0.0f);
}

static void tds_muestrear()
{
    static uint16_t muestras[15];
    static uint8_t n = 0, i = 0;
    muestras[i] = analogReadMilliVolts(pin_tds);
    i = (i + 1) % 15;
    if (n < 15) n++;
    uint16_t orden[15];
    memcpy(orden, muestras, n * sizeof orden[0]);
    std::sort(orden, orden + n);
    lect.tds_mv = orden[n / 2];   // mediana: quita picos de ruido
    lect.tds_ppm = tds_desde_mv(lect.tds_mv, 25);   // sin sensor de temperatura del agua: se asume 25 °C
}

// ── Público ─────────────────────────────────────────────────────────────────
void sensores_iniciar(int sda, int scl, int pin)
{
    Wire.begin(sda, scl, 400000);
    Wire.setTimeOut(10);
    lect.imu_ok = mpu_iniciar();
    Serial.println(lect.imu_ok ? "imu: MPU6050 en 0x68" : "imu: no contesta el MPU6050");
    lect.mag_ok = mag_iniciar();   // después del MPU: el bypass tiene que estar activo
    if (!lect.mag_ok) Serial.println("mag: no contesta (ni HMC5883L en 0x1E ni QMC5883L en 0x0D)");
    pin_tds = pin;
    lect.tds_ok = pin_tds >= 0;
}

void sensores_reiniciar_distancia()
{
    distancia = 0;
    velocidad = 0;
}

void sensores_actualizar()
{
    static uint32_t ultimo_imu = 0, ultimo_tds = 0;
    uint32_t ahora = millis();

    if (lect.tds_ok && ahora - ultimo_tds >= 100) {
        ultimo_tds = ahora;
        tds_muestrear();
    }

    if (ahora - ultimo_imu < 10) return;   // 100 Hz
    float dt = (ahora - ultimo_imu) / 1000.0f;
    ultimo_imu = ahora;
    if (dt > 0.1f) dt = 0.1f;

    float a[3], w[3];
    if (lect.imu_ok && mpu_leer(a, w)) {
        lect.ax = a[0], lect.ay = a[1], lect.az = a[2];
        static bool primera = true;
        static int muestras_sesgo = 0;
        if (primera) {   // arrancar el filtro con la gravedad real, si no las primeras lecturas parecen movimiento
            primera = false;
            memcpy(grav, a, sizeof grav);
        }
        if (muestras_sesgo < 100) {   // primer segundo: promedio del giroscopio = su sesgo
            muestras_sesgo++;
            for (int i = 0; i < 3; i++) giro_sesgo[i] += (w[i] - giro_sesgo[i]) / muestras_sesgo;
        }
        // gravedad = lo que cambia lento; lo demás es aceleración de la boya
        float lin[3];
        for (int i = 0; i < 3; i++) {
            grav[i] += 0.02f * (a[i] - grav[i]);
            lin[i] = (a[i] - grav[i]) * G;
        }
        float frente = fabsf(lin[0]) < 0.03f ? 0 : lin[0];   // banda muerta contra el ruido
        velocidad += frente * dt;
        velocidad -= velocidad * 0.3f * dt;                  // frenado lento contra el drift

        float wc[3] = {w[0] - giro_sesgo[0], w[1] - giro_sesgo[1], w[2] - giro_sesgo[2]};
        float mag_lin = sqrtf(lin[0] * lin[0] + lin[1] * lin[1] + lin[2] * lin[2]);
        float mag_giro = sqrtf(wc[0] * wc[0] + wc[1] * wc[1] + wc[2] * wc[2]);
        lin_prom += 0.05f * (mag_lin - lin_prom);
        giro_prom += 0.05f * (mag_giro - giro_prom);
        if (lin_prom < QUIETO_LIN && giro_prom < QUIETO_GIRO) {
            if (!quieto_desde) quieto_desde = ahora;
            if (ahora - quieto_desde > QUIETO_MS) {
                velocidad = 0;   // quieta: la velocidad es 0 (ZUPT)
                for (int i = 0; i < 3; i++) giro_sesgo[i] += 0.002f * (w[i] - giro_sesgo[i]);   // el sesgo cambia con la temperatura
            }
        } else {
            quieto_desde = 0;
        }
        lect.quieta = quieto_desde && ahora - quieto_desde > QUIETO_MS;
        if (!lect.quieta) distancia += fabsf(velocidad) * dt;
        lect.velocidad_ms = fabsf(velocidad);
        lect.distancia_m = distancia;
    }

    float m[3];
    static uint32_t ultimo_mag = 0;
    if (lect.mag_ok && ahora - ultimo_mag >= 50 && mag_leer(m)) {   // 20 Hz basta
        ultimo_mag = ahora;
        mag_calibrar(m);
        float g[3] = {grav[0], grav[1], grav[2]};
        if (!lect.imu_ok) g[0] = 0, g[1] = 0, g[2] = 1;          // sin IMU: se asume plana
        float r = rumbo(m, g);
        // promedio circular para que no tiemble
        float d = fmodf(r - lect.rumbo_deg + 540, 360) - 180;
        lect.rumbo_deg = fmodf(lect.rumbo_deg + 0.2f * d + 360, 360);
    }
}
