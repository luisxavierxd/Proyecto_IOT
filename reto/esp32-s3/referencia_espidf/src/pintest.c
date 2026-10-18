// Wiring check: every LCD bus pin toggles ALL HIGH / ALL LOW every 5 s. Measure at the S3 header and at the module.
#include "driver/gpio.h"
#include "esp_log.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "pins.h"

static const int PINS[] = {LCD_DATA_PINS_INIT, PIN_LCD_WR, PIN_LCD_RS, PIN_LCD_CS, PIN_LCD_RST, PIN_LCD_RD};

void pintest_run(void)
{
    for (int i = 0; i < sizeof PINS / sizeof PINS[0]; i++) {
        gpio_reset_pin(PINS[i]);
        gpio_set_direction(PINS[i], GPIO_MODE_OUTPUT);
    }
    for (int level = 1;; level ^= 1) {
        for (int i = 0; i < sizeof PINS / sizeof PINS[0]; i++) gpio_set_level(PINS[i], level);
        ESP_LOGI("pintest", "TODOS %s  (DB0-15, WR 39, RS 40, CS 41, REST 42, RD 48)", level ? "ALTO  ~3.3V" : "BAJO  0V");
        vTaskDelay(pdMS_TO_TICKS(5000));
    }
}
