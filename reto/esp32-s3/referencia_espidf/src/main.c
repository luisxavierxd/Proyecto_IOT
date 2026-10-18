// Ductobot S3 — tablet: SSD1963 dashboard (LVGL) with XPT2046 touch.
#include "esp_log.h"
#include "esp_chip_info.h"
#include "esp_psram.h"
#include "esp_heap_caps.h"
#include "esp_idf_version.h"
#include "nvs_flash.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "display.h"
#include "patterns.h"
#include "touch.h"
#include "ui.h"

// Bring-up tools, off for normal use
#define PIN_TEST 0       // toggle every bus pin (wiring check) instead of running the display
#define RUN_DIAG 0       // register read-back + bit-bang sweeps
#define RUN_PATTERNS 0   // F1 test patterns before the UI
#define LCD_PCLK_HZ (5 * 1000 * 1000)   // raise once stable (README F2)

static const char *TAG = "main";

void pintest_run(void);

void app_main(void)
{
    if (PIN_TEST) pintest_run();
    if (RUN_DIAG) display_diag(LCD_PCLK_HZ);
    display_init(LCD_PCLK_HZ);   // first: nothing else touches the bus GPIOs before this

    esp_err_t err = nvs_flash_init();
    if (err == ESP_ERR_NVS_NO_FREE_PAGES || err == ESP_ERR_NVS_NEW_VERSION_FOUND) {
        nvs_flash_erase();
        nvs_flash_init();
    }

    esp_chip_info_t ci;
    esp_chip_info(&ci);
    ESP_LOGI(TAG, "IDF %s, chip rev %d, %d cores, PSRAM %u KB", esp_get_idf_version(), ci.revision, ci.cores,
             (unsigned)(esp_psram_get_size() / 1024));

    if (RUN_PATTERNS) patterns_run();
    touch_init();
    ui_start();

    while (1) {
        vTaskDelay(pdMS_TO_TICKS(30000));
        ESP_LOGI(TAG, "heap int %u KB, psram %u KB",
                 (unsigned)(heap_caps_get_free_size(MALLOC_CAP_INTERNAL) / 1024),
                 (unsigned)(heap_caps_get_free_size(MALLOC_CAP_SPIRAM) / 1024));
    }
}
