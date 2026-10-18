#include <stdlib.h>
#include <string.h>
#include "driver/gpio.h"
#include "driver/spi_master.h"
#include "esp_log.h"
#include "nvs.h"
#include "pins.h"
#include "touch.h"

static const char *TAG = "touch";
static spi_device_handle_t dev;
static float cal[6];
static bool have_cal;

#define CMD_X  0xD0   // differential, 12-bit, PENIRQ stays enabled (PD = 00)
#define CMD_Y  0x90
#define CMD_Z1 0xB0
#define Z_MIN  80     // pressure threshold (raw Z1)
#define N 7           // samples per reading (median)

static int xfer(uint8_t cmd)
{
    spi_transaction_t t = {.length = 24, .flags = SPI_TRANS_USE_TXDATA | SPI_TRANS_USE_RXDATA, .tx_data = {cmd, 0, 0}};
    spi_device_polling_transmit(dev, &t);
    return ((t.rx_data[1] << 8) | t.rx_data[2]) >> 3 & 0xFFF;
}

static int cmp(const void *a, const void *b) { return *(const int *)a - *(const int *)b; }

void touch_init(void)
{
    spi_bus_config_t bus = {
        .mosi_io_num = PIN_T_DIN, .miso_io_num = PIN_T_DO, .sclk_io_num = PIN_T_CLK,
        .quadwp_io_num = -1, .quadhd_io_num = -1,
    };
    ESP_ERROR_CHECK(spi_bus_initialize(SPI2_HOST, &bus, SPI_DMA_DISABLED));
    spi_device_interface_config_t dc = {.clock_speed_hz = 1000000, .mode = 0, .spics_io_num = PIN_T_CS, .queue_size = 1};
    ESP_ERROR_CHECK(spi_bus_add_device(SPI2_HOST, &dc, &dev));

    gpio_config_t irq = {.pin_bit_mask = 1ULL << PIN_T_IRQ, .mode = GPIO_MODE_INPUT, .pull_up_en = GPIO_PULLUP_ENABLE};
    gpio_config(&irq);
    xfer(CMD_X);   // first conversion also arms PENIRQ

    nvs_handle_t h;
    size_t len = sizeof cal;
    if (nvs_open("touch", NVS_READONLY, &h) == ESP_OK) {
        have_cal = nvs_get_blob(h, "cal", cal, &len) == ESP_OK && len == sizeof cal;
        nvs_close(h);
    }
    ESP_LOGI(TAG, "XPT2046 ready, calibration %s", have_cal ? "loaded" : "missing");
}

bool touch_read_raw(int *x, int *y)
{
    if (gpio_get_level(PIN_T_IRQ)) return false;
    int xs[N], ys[N], z = 0;
    for (int i = 0; i < N; i++) {
        xs[i] = xfer(CMD_X);
        ys[i] = xfer(CMD_Y);
        z += xfer(CMD_Z1);
    }
    xfer(CMD_X);   // leave PD = 00 so PENIRQ works again
    if (z / N < Z_MIN || gpio_get_level(PIN_T_IRQ)) return false;   // lifted during sampling
    qsort(xs, N, sizeof(int), cmp);
    qsort(ys, N, sizeof(int), cmp);
    *x = xs[N / 2];
    *y = ys[N / 2];
    return true;
}

bool touch_get(int *sx, int *sy)
{
    int x, y;
    if (!have_cal || !touch_read_raw(&x, &y)) return false;
    int px = (int)(cal[0] * x + cal[1] * y + cal[2]);
    int py = (int)(cal[3] * x + cal[4] * y + cal[5]);
    *sx = px < 0 ? 0 : px >= LCD_W ? LCD_W - 1 : px;
    *sy = py < 0 ? 0 : py >= LCD_H ? LCD_H - 1 : py;
    return true;
}

bool touch_has_cal(void) { return have_cal; }

void touch_set_cal(const float m[6])
{
    memcpy(cal, m, sizeof cal);
    have_cal = true;
    nvs_handle_t h;
    if (nvs_open("touch", NVS_READWRITE, &h) == ESP_OK) {
        nvs_set_blob(h, "cal", cal, sizeof cal);
        nvs_commit(h);
        nvs_close(h);
    }
    ESP_LOGI(TAG, "cal saved: x = %.4f*xr + %.4f*yr + %.1f ; y = %.4f*xr + %.4f*yr + %.1f",
             cal[0], cal[1], cal[2], cal[3], cal[4], cal[5]);
}
