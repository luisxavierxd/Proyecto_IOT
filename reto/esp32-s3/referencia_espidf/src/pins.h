#pragma once
// 16-bit i80 pinout for the 5" SSD1963 module + DevKitC-1 (from notes/esp32s3_README.md section 4).
// Power (working setup, 2026-10-17):
//   module 5V + LED_A -> buck 5V, with 1000 uF electrolytic + 2.2 uF + 0.22 uF right at the module connector
//                        (without them the buck ripple shows as rolling white bars / unreadable screen)
//   module 3.3V       -> S3 3V3 (required: without it the logic only gets ~2.3 V through the bus pins)
//   S3 5V             -> buck or USB; GND common to everything. RD must be wired (ID read).
// Panel: 18-bit mode (0xB0 P1 = 0x08); 24-bit modes (0x20/0x24) show moving static. MADCTL 0x02, panel mounted rotated.
#define LCD_DATA_PINS_INIT 4, 5, 6, 7, 15, 16, 17, 18, 8, 3, 9, 10, 11, 12, 13, 14   // DB0..DB15
#define PIN_LCD_WR 39
#define PIN_LCD_RS 40
#define PIN_LCD_CS 41
#define PIN_LCD_RST 42     // module pin "REST"
#define PIN_LCD_RD 48      // held high (idle) so the bus is write-only

// Touch (XPT2046, SPI) — not used yet
#define PIN_T_CLK 47
#define PIN_T_DIN 21
#define PIN_T_DO 1
#define PIN_T_CS 2
#define PIN_T_IRQ 38

#define LCD_W 800
#define LCD_H 480
#define VID_W 480
#define VID_H 270
