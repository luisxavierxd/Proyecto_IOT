// Ductobot — ESP32-S3 "tablet": dashboard en la pantalla SSD1963 con touch.
//
// Calibración del touch: se hace sola la primera vez y queda guardada.
// Para repetirla, mantener la pantalla tocada mientras arranca (o presionar RST con el dedo en la pantalla).
#include <Arduino.h>
#include <Preferences.h>
#include <soc/gpio_reg.h>
#include <lvgl.h>
#include "pantalla.h"
#include "estado.h"
#include "ui.h"

#define USAR_SIMULACION 0   // 1 = boya falsa dentro de la S3 (para probar la pantalla sin la boya); 0 = boya real por ESP-NOW
#define PRUEBA_TOUCH 0      // 1 = 20 s imprimiendo lecturas crudas del touch al arrancar (diagnóstico)

Pantalla lcd;
Preferences prefs;

// ── Esperar a que el SSD1963 esté listo ─────────────────────────────────────
// Si todo se enciende al mismo tiempo, la S3 arranca antes de que el módulo se estabilice
// (capacitores cargando, convertidores del panel) y la inicialización se pierde.
// Por eso, antes de lcd.init(), se resetea el SSD1963 y se lee su ID (0xA1) hasta que conteste 01 57 61.
static const int DB[16] = {PIN_DB0, PIN_DB1, PIN_DB2, PIN_DB3, PIN_DB4, PIN_DB5, PIN_DB6, PIN_DB7,
                           PIN_DB8, PIN_DB9, PIN_DB10, PIN_DB11, PIN_DB12, PIN_DB13, PIN_DB14, PIN_DB15};

static bool ssd1963_contesta()
{
    digitalWrite(PIN_REST, LOW);  delay(10);
    digitalWrite(PIN_REST, HIGH); delay(120);
    digitalWrite(PIN_CS, LOW);
    // comando 0xA1 (RS bajo = comando)
    for (int i = 0; i < 16; i++) { pinMode(DB[i], OUTPUT); digitalWrite(DB[i], (0xA1 >> i) & 1); }
    digitalWrite(PIN_RS, LOW);  delayMicroseconds(1);
    digitalWrite(PIN_WR, LOW);  delayMicroseconds(1);
    digitalWrite(PIN_WR, HIGH); delayMicroseconds(1);
    // leer 3 bytes (RS alto = datos)
    for (int i = 0; i < 16; i++) pinMode(DB[i], INPUT_PULLUP);
    digitalWrite(PIN_RS, HIGH);
    uint8_t id[3];
    for (int k = 0; k < 3; k++) {
        digitalWrite(PIN_RD, LOW); delayMicroseconds(2);
        id[k] = 0;
        for (int i = 0; i < 8; i++) id[k] |= digitalRead(DB[i]) << i;
        digitalWrite(PIN_RD, HIGH); delayMicroseconds(2);
    }
    digitalWrite(PIN_CS, HIGH);
    return id[0] == 0x01 && id[1] == 0x57 && id[2] == 0x61;
}

static void esperar_pantalla()
{
    int ctl[] = {PIN_WR, PIN_RS, PIN_CS, PIN_RD, PIN_REST};
    for (int p : ctl) { pinMode(p, OUTPUT); digitalWrite(p, HIGH); }
    uint32_t t0 = millis();
    int intentos = 0;
    while (!ssd1963_contesta()) {
        intentos++;
        if (intentos == 1) Serial.println("pantalla: esperando a que el SSD1963 conteste...");
        if (millis() - t0 > 10000) {
            Serial.println("pantalla: el SSD1963 no contesta (revisar 3.3V, GND comun y cables del bus)");
            return;
        }
        delay(200);
    }
    Serial.printf("pantalla: SSD1963 listo (%d reintentos, %lu ms)\n", intentos, (unsigned long)(millis() - t0));
}

// ── LED RGB de la DevKit ────────────────────────────────────────────────────
// En la DevKitC-1 v1.0 el LED WS2812 está en GPIO48, que también es RD de la pantalla: los pulsos de RD
// (lectura del ID al arrancar) le llegan como datos y lo prenden muy brillante. Se apaga mandándole 24 bits
// en cero (0.4 us alto / 0.85 us bajo) con CS en alto para que el SSD1963 los ignore; RD termina en alto.
static void apagar_led_rgb()
{
    digitalWrite(PIN_CS, HIGH);
    pinMode(PIN_RD, OUTPUT);
    const uint32_t m = 1u << (PIN_RD - 32);
    const uint32_t mhz = getCpuFrequencyMhz(), alto = 400 * mhz / 1000, total = 1250 * mhz / 1000;
    digitalWrite(PIN_RD, LOW);
    delayMicroseconds(100);   // reset del WS2812
    portDISABLE_INTERRUPTS();
    for (int b = 0; b < 24; b++) {
        uint32_t t = ESP.getCycleCount();
        REG_WRITE(GPIO_OUT1_W1TS_REG, m);
        while (ESP.getCycleCount() - t < alto) {}
        REG_WRITE(GPIO_OUT1_W1TC_REG, m);
        while (ESP.getCycleCount() - t < total) {}
    }
    portENABLE_INTERRUPTS();
    delayMicroseconds(100);   // el WS2812 toma el color
    digitalWrite(PIN_RD, HIGH);
}

// ── Touch ───────────────────────────────────────────────────────────────────
static void calibrar_touch()
{
    uint16_t cal[8];
    // La calibración vale solo para la rotación con la que se hizo
    bool guardada = prefs.isKey("touch_cal") && prefs.getBytes("touch_cal", cal, sizeof cal) == sizeof cal &&
                    prefs.getUChar("touch_rot", 255) == PANTALLA_ROTACION;
    uint16_t x, y;
    bool dedo_al_arrancar = lcd.getTouchRaw(&x, &y);

    if (guardada && !dedo_al_arrancar) {
        lcd.setTouchCalibrate(cal);
        Serial.println("touch: calibracion cargada");
        return;
    }

    lcd.setTextDatum(middle_center);
    lcd.setTextColor(TFT_WHITE);
    if (dedo_al_arrancar) {   // esperar a que suelte para no tomar ese toque como primer punto
        lcd.fillScreen(TFT_BLACK);
        lcd.setTextSize(3);
        lcd.drawString("Suelta la pantalla", lcd.width() / 2, lcd.height() / 2);
        while (lcd.getTouchRaw(&x, &y)) delay(20);
        delay(300);
    }
    lcd.fillScreen(TFT_BLACK);
    lcd.setTextSize(3);
    lcd.drawString("Calibracion del touch", lcd.width() / 2, lcd.height() / 2 - 20);
    lcd.setTextSize(2);
    lcd.drawString("Toca la punta de cada flecha", lcd.width() / 2, lcd.height() / 2 + 20);
    lcd.calibrateTouch(cal, TFT_WHITE, TFT_BLACK, 30);
    prefs.putBytes("touch_cal", cal, sizeof cal);
    prefs.putUChar("touch_rot", PANTALLA_ROTACION);
    Serial.println("touch: calibracion nueva guardada");
}

// Reloj del encabezado presionado 3 s: borra la calibración y reinicia (se vuelve a calibrar al arrancar)
void ui_recalibrar_touch()
{
    Serial.println("touch: recalibrar");
    prefs.remove("touch_cal");
    delay(100);
    ESP.restart();
}

// Lo llama la UI cuando se presiona un botón de la pantalla Video: se avisa a la Pi
void ui_boton_presionado(Boton b, bool activo)
{
    static const char *nombres[] = {"estado", "captura", "deteccion", "luz", "detener"};
    if (b == BOTON_LUZ) {
        activo = !estado.luz;   // cada toque cambia la luz de la boya
        enlace_boya_luz(activo);
    }
    enlace_pi_boton(nombres[b], activo);
}

void setup()
{
    Serial.setRxBufferSize(16384);  // mensajes y cuadros de video de la Pi mientras LVGL dibuja
    Serial.begin(BAUDIOS_PI);
    prefs.begin("ductobot");

    esperar_pantalla();
    if (!lcd.init()) Serial.println("ERROR: la pantalla no inicializo");
    lcd.setRotation(PANTALLA_ROTACION);
    lcd.fillScreen(TFT_BLACK);
    apagar_led_rgb();

    if (PRUEBA_TOUCH) {
        lcd.setTextDatum(middle_center);
        lcd.setTextColor(TFT_WHITE);
        lcd.setTextSize(3);
        lcd.drawString("Prueba de touch: toca la pantalla", lcd.width() / 2, lcd.height() / 2);
        uint32_t t0 = millis();
        while (millis() - t0 < 20000) {
            uint16_t x = 0, y = 0;
            bool toque = lcd.getTouchRaw(&x, &y);
            Serial.printf("touch raw: %d  x=%u y=%u  IRQ(38)=%d\n", toque, x, y, digitalRead(PIN_T_IRQ));
            if (toque) lcd.fillCircle(x * lcd.width() / 4096, y * lcd.height() / 4096, 4, TFT_RED);
            delay(200);
        }
    }
    calibrar_touch();

    ui_iniciar(lcd);
    if (!USAR_SIMULACION) enlace_boya_iniciar();
    Serial.println("dashboard listo");
}

void loop()
{
    static uint32_t ultima_sim = 0, ultimo_vivo = 0;
    if (millis() - ultimo_vivo >= 10000) {
        ultimo_vivo = millis();
        Serial.printf("vivo t=%lu s\n", (unsigned long)(millis() / 1000));
    }
    if (USAR_SIMULACION && millis() - ultima_sim >= 250) {
        ultima_sim = millis();
        simulacion_actualizar();
    }
    if (!USAR_SIMULACION) enlace_boya_actualizar();
    enlace_pi_actualizar();
    lv_timer_handler();
    delay(5);
}
