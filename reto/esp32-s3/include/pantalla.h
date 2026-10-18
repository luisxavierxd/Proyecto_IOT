#pragma once
// Configuración de la pantalla para LovyanGFX: SSD1963 5" 800x480, bus paralelo de 16 bits + touch XPT2046.
// Los valores salen de las pruebas del 2026-10-17 (ver referencia_espidf/README.md):
//   - panel en modo 18 bits (0xB0 P1 = 0x08): en 24 bits se ve estática en movimiento
//   - colores en orden RGB
//   - RD tiene que estar conectado (se usa para leer el ID)
//   - resistencia de 4.7 kΩ entre GPIO0 y 3V3: sin ella, al encender desde el buck la S3 arrancaba en modo descarga
//   - el touch se lee sin IRQ (T_IRQ no bajaba al tocar)
#define LGFX_USE_V1
#include <LovyanGFX.hpp>

// Pines (ESP32-S3 DevKitC-1 N16R8)
#define PIN_DB0 4
#define PIN_DB1 5
#define PIN_DB2 6
#define PIN_DB3 7
#define PIN_DB4 15
#define PIN_DB5 16
#define PIN_DB6 17
#define PIN_DB7 18
#define PIN_DB8 8
#define PIN_DB9 3
#define PIN_DB10 9
#define PIN_DB11 10
#define PIN_DB12 11
#define PIN_DB13 12
#define PIN_DB14 13
#define PIN_DB15 14
#define PIN_WR 39
#define PIN_RS 40
#define PIN_CS 41
#define PIN_REST 42
#define PIN_RD 48

#define PIN_T_CLK 47
#define PIN_T_DIN 21
#define PIN_T_DO 1
#define PIN_T_CS 2
#define PIN_T_IRQ 38

#define PANTALLA_ANCHO 800
#define PANTALLA_ALTO 480
#define PANTALLA_ROTACION 0   // horizontal, se ve mejor viendo desde arriba; 2 = girada 180° (el touch se recalibra solo al cambiarla)

class Pantalla : public lgfx::LGFX_Device
{
    lgfx::Panel_SSD1963 _panel;
    lgfx::Bus_Parallel16 _bus;
    lgfx::Touch_XPT2046 _touch;

public:
    Pantalla()
    {
        {
            auto cfg = _bus.config();
            cfg.freq_write = 10000000;   // 10 MHz: estable en protoboard; subir con cuidado
            cfg.pin_wr = PIN_WR;
            cfg.pin_rd = PIN_RD;
            cfg.pin_rs = PIN_RS;
            cfg.pin_d0 = PIN_DB0;   cfg.pin_d1 = PIN_DB1;   cfg.pin_d2 = PIN_DB2;   cfg.pin_d3 = PIN_DB3;
            cfg.pin_d4 = PIN_DB4;   cfg.pin_d5 = PIN_DB5;   cfg.pin_d6 = PIN_DB6;   cfg.pin_d7 = PIN_DB7;
            cfg.pin_d8 = PIN_DB8;   cfg.pin_d9 = PIN_DB9;   cfg.pin_d10 = PIN_DB10; cfg.pin_d11 = PIN_DB11;
            cfg.pin_d12 = PIN_DB12; cfg.pin_d13 = PIN_DB13; cfg.pin_d14 = PIN_DB14; cfg.pin_d15 = PIN_DB15;
            _bus.config(cfg);
            _panel.setBus(&_bus);
        }
        {
            auto cfg = _panel.config();
            cfg.pin_cs = PIN_CS;
            cfg.pin_rst = PIN_REST;
            cfg.pin_busy = -1;
            cfg.panel_width = PANTALLA_ANCHO;
            cfg.panel_height = PANTALLA_ALTO;
            cfg.memory_width = PANTALLA_ANCHO;
            cfg.memory_height = PANTALLA_ALTO;
            cfg.offset_rotation = 0;
            cfg.readable = true;
            cfg.rgb_order = true;     // RGB (si rojo y azul salen cambiados, poner false)
            cfg.dlen_16bit = true;
            cfg.bus_shared = false;
            _panel.config(cfg);
        }
        {
            auto t = _panel.config_timing_params();
            t.data_width = (lgfx::Panel_SSD1963::panel_data_width_t)0x08;   // 18 bits (valor de Quantum)
            t.refresh_rate = 60;
            _panel.config_timing_params(t);
        }
        {
            auto cfg = _touch.config();
            cfg.spi_host = SPI2_HOST;
            cfg.freq = 1000000;
            cfg.pin_sclk = PIN_T_CLK;
            cfg.pin_mosi = PIN_T_DIN;
            cfg.pin_miso = PIN_T_DO;
            cfg.pin_cs = PIN_T_CS;
            cfg.pin_int = -1;   // sin IRQ: el pin T_IRQ no bajaba al tocar; se detecta por presion leida por SPI
            cfg.bus_shared = false;
            cfg.x_min = 0;
            cfg.x_max = 4095;
            cfg.y_min = 0;
            cfg.y_max = 4095;
            _touch.config(cfg);
            _panel.setTouch(&_touch);
        }
        setPanel(&_panel);
    }
};
