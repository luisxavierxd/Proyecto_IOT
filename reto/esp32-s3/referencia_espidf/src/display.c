// SSD1963 800x480 over the S3 LCD_CAM i80 peripheral, 16-bit bus (RGB565, one pixel per WR cycle).
// Init table: MCUFRIEND_kbv SSD1963_800_regValues + Quantum overrides (0xB0 P1/P2, MADCTL 0x02 after display on).
#include <stdio.h>
#include "driver/gpio.h"
#include "esp_lcd_panel_io.h"
#include "esp_lcd_io_i80.h"
#include "esp_heap_caps.h"
#include "esp_log.h"
#include "esp_timer.h"
#include "esp_rom_sys.h"
#include "soc/gpio_reg.h"
#include "esp_cpu.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "freertos/semphr.h"
#include "display.h"
#include "pins.h"

static const char *TAG = "disp";
static esp_lcd_panel_io_handle_t io;
static SemaphoreHandle_t lcd_mtx;    // window + color must stay paired
static SemaphoreHandle_t done_sem;
static void (*user_cb)(void *);
static void *user_arg;

typedef struct { uint8_t cmd; uint8_t n; uint8_t d[8]; uint16_t delay_ms; } init_t;
static const init_t INIT[] = {
    {0xE2, 3, {0x1E, 0x02, 0x54}, 0},                                // PLL multiplier
    {0xE0, 1, {0x01}, 10},                                           // PLL enable
    {0xE0, 1, {0x03}, 10},                                           // lock PLL
    {0x01, 0, {0}, 100},                                             // soft reset
    {0xE6, 3, {0x03, 0xFF, 0xFF}, 0},                                // pixel clock
    {0xB0, 7, {0x08, 0x00, 0x03, 0x1F, 0x01, 0xDF, 0x00}, 0},        // panel mode, 800x480 (Quantum value)
    {0xB4, 8, {0x03, 0xA0, 0x00, 0x2E, 0x30, 0x00, 0x0F, 0x00}, 0},  // HSYNC
    {0xB6, 7, {0x02, 0x0D, 0x00, 0x10, 0x10, 0x00, 0x08}, 0},        // VSYNC
    {0xBA, 1, {0x0F}, 0},                                            // GPIO out
    {0xB8, 2, {0x07, 0x01}, 0},
    {0xF0, 1, {0x03}, 1},                                            // pixel data interface: 16-bit RGB565
    {0x28, 0, {0}, 0},
    {0x11, 0, {0}, 100},                                             // sleep out
    {0x29, 0, {0}, 0},                                               // display on
    {0xBE, 6, {0x06, 0xF0, 0x01, 0xF0, 0x00, 0x00}, 0},              // backlight PWM
    {0xD0, 1, {0x0D}, 0},
    {0x36, 1, {0x02}, 0},                                            // MADCTL, exactly 1 byte (Quantum)
};

static bool IRAM_ATTR on_done(esp_lcd_panel_io_handle_t h, esp_lcd_panel_io_event_data_t *e, void *ctx)
{
    BaseType_t woken = pdFALSE;
    if (user_cb) {
        void (*cb)(void *) = user_cb;
        user_cb = NULL;
        cb(user_arg);
    } else {
        xSemaphoreGiveFromISR(done_sem, &woken);
    }
    return woken == pdTRUE;
}

static void window(int x0, int y0, int x1, int y1)
{
    uint8_t c[4] = {x0 >> 8, x0 & 255, x1 >> 8, x1 & 255};
    uint8_t r[4] = {y0 >> 8, y0 & 255, y1 >> 8, y1 & 255};
    esp_lcd_panel_io_tx_param(io, 0x2A, c, 4);
    esp_lcd_panel_io_tx_param(io, 0x2B, r, 4);
}

// --- Bit-bang access (before the i80 peripheral owns the pins) ---
// SSD1963 answers 0xA1 with 01 57 61 01 FF. Reads are done with pull-up and pull-down: if a line changes, nobody drives it.
static const int DB[16] = {LCD_DATA_PINS_INIT};
static void led_off(void);

static void ctl_gpio(void)
{
    uint64_t ctl = (1ULL << PIN_LCD_WR) | (1ULL << PIN_LCD_RS) | (1ULL << PIN_LCD_CS) | (1ULL << PIN_LCD_RD);
    gpio_config_t o = {.pin_bit_mask = ctl, .mode = GPIO_MODE_OUTPUT};
    gpio_config(&o);
    gpio_set_level(PIN_LCD_WR, 1);
    gpio_set_level(PIN_LCD_RD, 1);
    gpio_set_level(PIN_LCD_CS, 0);
}

static void bb_write_cmd(uint8_t cmd)
{
    for (int i = 0; i < 16; i++) {
        gpio_reset_pin(DB[i]);
        gpio_set_direction(DB[i], GPIO_MODE_OUTPUT);
        gpio_set_level(DB[i], i < 8 ? (cmd >> i) & 1 : 0);
    }
    gpio_set_level(PIN_LCD_RS, 0);
    esp_rom_delay_us(1);
    gpio_set_level(PIN_LCD_WR, 0);
    esp_rom_delay_us(1);
    gpio_set_level(PIN_LCD_WR, 1);
    esp_rom_delay_us(1);
}

static void bb_data(uint8_t v)
{
    gpio_set_level(PIN_LCD_RS, 1);
    for (int i = 0; i < 8; i++) gpio_set_level(DB[i], (v >> i) & 1);
    esp_rom_delay_us(1);
    gpio_set_level(PIN_LCD_WR, 0);
    esp_rom_delay_us(1);
    gpio_set_level(PIN_LCD_WR, 1);
    esp_rom_delay_us(1);
}

static void bb_read(uint16_t *out, int n, gpio_pull_mode_t pull)
{
    for (int i = 0; i < 16; i++) {
        gpio_set_direction(DB[i], GPIO_MODE_INPUT);
        gpio_set_pull_mode(DB[i], pull);
    }
    gpio_set_level(PIN_LCD_RS, 1);
    for (int k = 0; k < n; k++) {
        gpio_set_level(PIN_LCD_RD, 0);
        esp_rom_delay_us(2);
        uint16_t v = 0;
        for (int i = 0; i < 16; i++) v |= gpio_get_level(DB[i]) << i;
        out[k] = v;
        gpio_set_level(PIN_LCD_RD, 1);
        esp_rom_delay_us(2);
    }
}

static void read_id(void)
{
    ctl_gpio();
    uint16_t up[5], dn[5];
    bb_write_cmd(0xA1);
    bb_read(up, 5, GPIO_PULLUP_ONLY);
    bb_write_cmd(0xA1);
    bb_read(dn, 5, GPIO_PULLDOWN_ONLY);
    gpio_set_level(PIN_LCD_CS, 1);

    ESP_LOGI(TAG, "ID 0xA1 (pull-up):   %04X %04X %04X %04X %04X", up[0], up[1], up[2], up[3], up[4]);
    ESP_LOGI(TAG, "ID 0xA1 (pull-down): %04X %04X %04X %04X %04X", dn[0], dn[1], dn[2], dn[3], dn[4]);
    uint16_t floating = 0;
    for (int k = 0; k < 5; k++) floating |= up[k] ^ dn[k];
    if (floating) ESP_LOGW(TAG, "lines not driven by the panel (bit mask DB0..15): %04X", floating);
    bool ok = (up[1] & 0xFF) == 0x57 && (up[2] & 0xFF) == 0x61;
    ESP_LOGI(TAG, "SSD1963 %s", ok ? "DETECTADO" : "NO responde");

    for (int i = 0; i < 16; i++) gpio_set_pull_mode(DB[i], GPIO_FLOATING);
    led_off();
}


// The DevKitC-1 v1.0 WS2812 LED shares GPIO48 with RD: RD pulses look like LED data and light it up.
// Send 24 zero bits (0.4 us high / 0.85 us low) with CS high so the SSD1963 ignores them; RD ends high (idle).
static void led_off(void)
{
    gpio_set_level(PIN_LCD_CS, 1);
    const uint32_t m = 1u << (PIN_LCD_RD - 32), hi = 96, lo = 204;   // cycles at 240 MHz
    gpio_set_level(PIN_LCD_RD, 0);
    esp_rom_delay_us(100);                                          // WS2812 reset/latch
    portDISABLE_INTERRUPTS();
    for (int b = 0; b < 24; b++) {
        uint32_t t = esp_cpu_get_cycle_count();
        REG_WRITE(GPIO_OUT1_W1TS_REG, m);
        while (esp_cpu_get_cycle_count() - t < hi) {}
        REG_WRITE(GPIO_OUT1_W1TC_REG, m);
        while (esp_cpu_get_cycle_count() - t < hi + lo) {}
    }
    portENABLE_INTERRUPTS();
    esp_rom_delay_us(100);
    gpio_set_level(PIN_LCD_RD, 1);
}

static void hw_reset(void)
{
    gpio_config_t o = {.pin_bit_mask = (1ULL << PIN_LCD_RST) | (1ULL << PIN_LCD_RD), .mode = GPIO_MODE_OUTPUT};
    gpio_config(&o);
    gpio_set_level(PIN_LCD_RD, 1);
    gpio_set_level(PIN_LCD_RST, 0); vTaskDelay(pdMS_TO_TICKS(20));
    gpio_set_level(PIN_LCD_RST, 1); vTaskDelay(pdMS_TO_TICKS(120));
}

// --- Diagnostics: read registers back to see which writes the SSD1963 actually took ---
static void dump(const char *tag)
{
    static const struct { uint8_t cmd, n; const char *name; } R[] = {
        {0xE3, 3, "E3 pll M/N   (1E 02 54)"}, {0xE4, 1, "E4 pll stat  (04=lock)"},
        {0xB1, 7, "B1 lcd mode  (08 00 03 1F 01 DF 00)"}, {0xF1, 1, "F1 pix iface (03)"},
        {0x0A, 1, "0A power     (bit2 disp on)"}, {0x0B, 1, "0B addr mode (02)"},
        {0xBF, 6, "BF pwm conf"},
    };
    for (int r = 0; r < sizeof R / sizeof R[0]; r++) {
        uint16_t v[8];
        bb_write_cmd(R[r].cmd);
        bb_read(v, R[r].n, GPIO_PULLUP_ONLY);
        char line[64];
        int o = 0;
        for (int k = 0; k < R[r].n; k++) o += snprintf(line + o, sizeof line - o, "%02X ", v[k] & 0xFF);
        ESP_LOGI(TAG, "[%s] %-36s -> %s", tag, R[r].name, line);
    }
}

// Bit-bang pixel stream: DB pins are all < 32 (bank 0), WR is in bank 1
static void bb_rect(int x, int y, int w, int h, uint16_t c)
{
    uint32_t set = 0, clr = 0;
    for (int i = 0; i < 16; i++) {
        if ((c >> i) & 1) set |= 1u << DB[i];
        else clr |= 1u << DB[i];
    }
    int x1 = x + w - 1, y1 = y + h - 1;
    uint8_t ca[4] = {x >> 8, x & 255, x1 >> 8, x1 & 255}, ra[4] = {y >> 8, y & 255, y1 >> 8, y1 & 255};
    bb_write_cmd(0x2A); for (int i = 0; i < 4; i++) bb_data(ca[i]);
    bb_write_cmd(0x2B); for (int i = 0; i < 4; i++) bb_data(ra[i]);
    bb_write_cmd(0x2C);
    gpio_set_level(PIN_LCD_RS, 1);
    REG_WRITE(GPIO_OUT_W1TS_REG, set);
    REG_WRITE(GPIO_OUT_W1TC_REG, clr);
    const uint32_t wr = 1u << (PIN_LCD_WR - 32);
    for (int p = 0; p < w * h; p++) {
        REG_WRITE(GPIO_OUT1_W1TC_REG, wr);
        REG_WRITE(GPIO_OUT1_W1TC_REG, wr);   // stretch the low phase
        REG_WRITE(GPIO_OUT1_W1TS_REG, wr);
        REG_WRITE(GPIO_OUT1_W1TS_REG, wr);
    }
}

static void bb_cmd(uint8_t cmd, const uint8_t *d, int n)
{
    bb_write_cmd(cmd);
    for (int k = 0; k < n; k++) bb_data(d[k]);
}

void display_diag(uint32_t pclk_hz)
{
    hw_reset();
    read_id();

    // Slow bit-bang init (same table), then sweep panel mode (0xB0 P1) and pixel clock (0xE6).
    hw_reset();
    ctl_gpio();
    for (size_t i = 0; i < sizeof INIT / sizeof INIT[0]; i++) {
        bb_cmd(INIT[i].cmd, INIT[i].d, INIT[i].n);
        if (INIT[i].delay_ms) vTaskDelay(pdMS_TO_TICKS(INIT[i].delay_ms));
    }
    dump("bitbang");

    // Panel mode sweep result (2026-10-17): 18-bit modes (B0 P1 = 08/00/0C) are clean, 24-bit (20/24) show moving static.
    // Orientation sweep: MADCTL 0x36 values; N white squares (center top) = variant number.
    // Orientation: MADCTL 0x02 is correct (panel mounted upside down, user rotates it).
    // Rolling white bars sweep: backlight PWM (0xBE) and pixel clock (0xE6).
    static const struct { uint8_t be[6]; uint8_t e6[3]; const char *what; } V[] = {
        {{0x06, 0xF0, 0x01, 0xF0, 0x00, 0x00}, {0x03, 0xFF, 0xFF}, "actual: PWM F0, pclk ~25 MHz"},
        {{0x06, 0xFF, 0x01, 0xFF, 0x00, 0x00}, {0x03, 0xFF, 0xFF}, "PWM 100% (FF)"},
        {{0x01, 0xF0, 0x01, 0xF0, 0x00, 0x00}, {0x03, 0xFF, 0xFF}, "PWM frecuencia alta (PWMF=01)"},
        {{0x20, 0xF0, 0x01, 0xF0, 0x00, 0x00}, {0x03, 0xFF, 0xFF}, "PWM frecuencia baja (PWMF=20)"},
        {{0x06, 0xFF, 0x01, 0xFF, 0x00, 0x00}, {0x01, 0xFF, 0xFF}, "PWM 100% + pclk ~12 MHz"},
        {{0x06, 0xFF, 0x01, 0xFF, 0x00, 0x00}, {0x02, 0x00, 0x00}, "PWM 100% + pclk ~19 MHz"},
    };
    for (int v = 0; v < sizeof V / sizeof V[0]; v++) {
        bb_cmd(0xBE, V[v].be, 6);
        bb_cmd(0xE6, V[v].e6, 3);
        bb_rect(0, 0, LCD_W, LCD_H, 0x0000);
        bb_rect(0, 0, LCD_W, 1, 0xFFFF); bb_rect(0, LCD_H - 1, LCD_W, 1, 0xFFFF);
        bb_rect(0, 0, 1, LCD_H, 0xFFFF); bb_rect(LCD_W - 1, 0, 1, LCD_H, 0xFFFF);
        bb_rect(4, 4, 80, 80, 0xF800);                          // top-left red
        bb_rect(LCD_W - 84, 4, 80, 80, 0x07E0);                 // top-right green
        bb_rect(4, LCD_H - 84, 80, 80, 0x001F);                 // bottom-left blue
        bb_rect(LCD_W - 84, LCD_H - 84, 80, 80, 0xFFE0);        // bottom-right yellow
        bb_rect(250, 225, 200, 30, 0xFFFF);                     // arrow shaft
        for (int i = 0; i < 100; i += 2) bb_rect(450 + i, 240 - (100 - i), 2, 2 * (100 - i), 0xFFFF);  // head ->
        for (int k = 0; k <= v; k++) bb_rect(340 + k * 30, 20, 20, 20, 0xFFFF);
        ESP_LOGI(TAG, "VARIANTE %d: %s", v + 1, V[v].what);
        vTaskDelay(pdMS_TO_TICKS(8000));
    }
    led_off();
    gpio_set_level(PIN_LCD_CS, 1);
}

void display_init(uint32_t pclk_hz)
{
    lcd_mtx = xSemaphoreCreateMutex();
    done_sem = xSemaphoreCreateBinary();

    hw_reset();
    read_id();

    esp_lcd_i80_bus_handle_t bus;
    esp_lcd_i80_bus_config_t bc = {
        .clk_src = LCD_CLK_SRC_DEFAULT,
        .dc_gpio_num = PIN_LCD_RS,
        .wr_gpio_num = PIN_LCD_WR,
        .data_gpio_nums = {LCD_DATA_PINS_INIT},
        .bus_width = 16,
        .max_transfer_bytes = LCD_W * LCD_H * 2,
        .dma_burst_size = 64,
    };
    ESP_ERROR_CHECK(esp_lcd_new_i80_bus(&bc, &bus));
    esp_lcd_panel_io_i80_config_t ic = {
        .cs_gpio_num = PIN_LCD_CS,
        .pclk_hz = pclk_hz,
        .trans_queue_depth = 10,
        .on_color_trans_done = on_done,
        .dc_levels = {.dc_idle_level = 0, .dc_cmd_level = 0, .dc_dummy_level = 0, .dc_data_level = 1},
        .lcd_cmd_bits = 8,
        .lcd_param_bits = 8,
    };
    ESP_ERROR_CHECK(esp_lcd_new_panel_io_i80(bus, &ic, &io));

    for (size_t i = 0; i < sizeof INIT / sizeof INIT[0]; i++) {
        esp_lcd_panel_io_tx_param(io, INIT[i].cmd, INIT[i].n ? INIT[i].d : NULL, INIT[i].n);
        if (INIT[i].delay_ms) vTaskDelay(pdMS_TO_TICKS(INIT[i].delay_ms));
    }
    ESP_LOGI(TAG, "SSD1963 init done, pclk %lu Hz", (unsigned long)pclk_hz);
}

void *display_alloc(size_t bytes, bool psram)
{
    return esp_lcd_i80_alloc_draw_buffer(io, bytes, psram ? MALLOC_CAP_SPIRAM : 0);
}

void display_push_async(int x, int y, int w, int h, const void *px, void (*done_cb)(void *), void *arg)
{
    xSemaphoreTake(lcd_mtx, portMAX_DELAY);
    user_cb = done_cb;
    user_arg = arg;
    window(x, y, x + w - 1, y + h - 1);
    esp_err_t err = esp_lcd_panel_io_tx_color(io, 0x2C, px, (size_t)w * h * 2);
    xSemaphoreGive(lcd_mtx);
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "tx_color %dx%d @%d,%d: %s", w, h, x, y, esp_err_to_name(err));
        user_cb = NULL;
        if (done_cb) done_cb(arg);
        else xSemaphoreGive(done_sem);
    }
}

void display_push(int x, int y, int w, int h, const void *px)
{
    display_push_async(x, y, w, h, px, NULL, NULL);
    xSemaphoreTake(done_sem, portMAX_DELAY);
}
