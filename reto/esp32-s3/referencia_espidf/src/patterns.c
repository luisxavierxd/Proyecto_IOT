#include <string.h>
#include "esp_log.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "display.h"
#include "pins.h"

static const char *TAG = "pattern";
static uint16_t *fb;

#define RGB(r, g, b) (uint16_t)((((r) & 0xF8) << 8) | (((g) & 0xFC) << 3) | ((b) >> 3))

static void fill(uint16_t c)
{
    for (int i = 0; i < LCD_W * LCD_H; i++) fb[i] = c;
}

static void rect(int x, int y, int w, int h, uint16_t c)
{
    for (int j = y; j < y + h; j++)
        for (int i = x; i < x + w; i++) fb[j * LCD_W + i] = c;
}

static uint32_t push_full(void)
{
    int64_t t0 = esp_timer_get_time();
    display_push(0, 0, LCD_W, LCD_H, fb);
    return (uint32_t)(esp_timer_get_time() - t0);
}

static void hold(const char *name, int ms)
{
    uint32_t us = push_full();
    ESP_LOGI(TAG, "%-14s push %lu us", name, (unsigned long)us);
    vTaskDelay(pdMS_TO_TICKS(ms));
}

void patterns_run(void)
{
    fb = display_alloc(LCD_W * LCD_H * 2, true);
    if (!fb) { ESP_LOGE(TAG, "no PSRAM framebuffer"); return; }

    static const struct { const char *n; uint16_t c; } solid[] = {
        {"rojo", 0xF800}, {"verde", 0x07E0}, {"azul", 0x001F}, {"blanco", 0xFFFF}, {"negro", 0x0000},
    };
    for (int i = 0; i < 5; i++) { fill(solid[i].c); hold(solid[i].n, 1000); }

    // 8 color bars on top half, R/G/B/gray ramps below
    static const uint16_t bars[8] = {0xFFFF, 0xFFE0, 0x07FF, 0x07E0, 0xF81F, 0xF800, 0x001F, 0x0000};
    for (int b = 0; b < 8; b++) rect(b * 100, 0, 100, 240, bars[b]);
    for (int x = 0; x < LCD_W; x++) {
        int v = x * 255 / (LCD_W - 1);
        for (int y = 240; y < 300; y++) fb[y * LCD_W + x] = RGB(v, 0, 0);
        for (int y = 300; y < 360; y++) fb[y * LCD_W + x] = RGB(0, v, 0);
        for (int y = 360; y < 420; y++) fb[y * LCD_W + x] = RGB(0, 0, v);
        for (int y = 420; y < 480; y++) fb[y * LCD_W + x] = RGB(v, v, v);
    }
    hold("barras+rampas", 4000);

    // Orientation: 1 px white border, corner squares TL red / TR green / BL blue / BR yellow, arrow pointing right
    fill(0x0000);
    rect(0, 0, LCD_W, 1, 0xFFFF); rect(0, LCD_H - 1, LCD_W, 1, 0xFFFF);
    rect(0, 0, 1, LCD_H, 0xFFFF); rect(LCD_W - 1, 0, 1, LCD_H, 0xFFFF);
    rect(4, 4, 60, 60, 0xF800);
    rect(LCD_W - 64, 4, 60, 60, 0x07E0);
    rect(4, LCD_H - 64, 60, 60, 0x001F);
    rect(LCD_W - 64, LCD_H - 64, 60, 60, 0xFFE0);
    rect(250, 225, 200, 30, 0xFFFF);                       // shaft
    for (int i = 0; i < 100; i++) rect(450 + i, 240 - (100 - i), 1, 2 * (100 - i), 0xFFFF);  // head ->
    rect(380, 100, 40, 40, 0xF800);                        // small red square above center = "arriba"
    hold("orientacion", 8000);

    // 480x270 video window timing
    uint16_t *win = display_alloc(VID_W * VID_H * 2, true);
    if (win) {
        for (int y = 0; y < VID_H; y++)
            for (int x = 0; x < VID_W; x++) win[y * VID_W + x] = RGB(x * 255 / VID_W, y * 255 / VID_H, 128);
        fill(0x2945); push_full();
        int64_t t0 = esp_timer_get_time();
        const int N = 20;
        for (int i = 0; i < N; i++) display_push((LCD_W - VID_W) / 2, (LCD_H - VID_H) / 2, VID_W, VID_H, win);
        ESP_LOGI(TAG, "ventana 480x270 push %lu us (media de %d)", (unsigned long)((esp_timer_get_time() - t0) / N), N);
        vTaskDelay(pdMS_TO_TICKS(2000));
        free(win);
    }
    free(fb);
}
