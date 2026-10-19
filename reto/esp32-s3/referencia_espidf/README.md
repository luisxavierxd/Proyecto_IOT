# Referencia ESP-IDF: bring-up de la pantalla (2026-10-17)

Primera versión del firmware de la S3, hecha con **ESP-IDF 5.5** (PlatformIO `framework = espidf`) para levantar la pantalla SSD1963. El proyecto del equipo se pasó a **Arduino** (`../`), pero aquí quedan el código y lo que se descubrió con él. **No se usa en producción.**

> Volver al firmware que sí se usa: [`../README.md`](../README.md) (conexiones, pantallas, protocolo con la Pi). Vista general del proyecto: [`../../README.md`](../../README.md).

## Qué hay

| Archivo | Qué hace | Estado |
|---|---|---|
| `src/display.c` | Driver SSD1963 por el periférico `LCD_CAM` (i80, 16 bits) + lectura del ID por bit-bang + diagnóstico que relee registros y barre `0xB0` / `0xE6` / `0x36` | Probado en hardware |
| `src/patterns.c` | Patrones de prueba (rellenos, barras, rampas, orientación) y tiempos de envío | Probado |
| `src/pintest.c` | Pone todos los pines del bus en alto/bajo cada 5 s, para revisar el cableado con multímetro | Probado (encontró RD desconectado) |
| `src/ui.c` | Dashboard LVGL 9 (misma UI que la versión Arduino) | Probado sin touch |
| `src/touch.c` | XPT2046 propio con calibración afín de 3 puntos en NVS | **Sin compilar** |

Modos en `src/main.c`: `PIN_TEST`, `RUN_DIAG`, `RUN_PATTERNS`.

## Hallazgos (valen también para la versión Arduino)

**Hardware**

- **ESP32-S3 N16R8** (flash BOYA `0x68`, 16 MB; PSRAM octal de 8 MB). La flash BOYA arranca bien en la S3; el problema de Quantum era del ROM del ESP32 clásico.
- **No usar el USB nativo de la S3 con la laptop durante el bring-up**: provocó dos pantallazos azules en Windows (`0xEF CRITICAL_PROCESS_DIED`). Programar y ver logs por el **CH343** (UART0).
- **RD tiene que estar conectado** (GPIO48). Sin RD no se puede leer el ID y no hay forma de saber si el SSD1963 contesta.
- En la DevKitC-1 v1.0, GPIO48 también va al LED RGB WS2812: los pulsos de RD lo prenden. Se apaga mandándole 24 bits en cero con CS en alto (`led_off()`).
- **El pin `5V` del módulo es obligatorio** (alimenta el panel y el backlight), y **el pin `3.3V` del módulo va al 3V3 de la S3** (lógica). Sin el 3.3 V, la lógica solo recibe ~2.3 V por los pines del bus (alimentación parásita).
- **`LED_A` va al 5 V**: llega directo a un driver boost del backlight. Sin él no prende la luz.
- **Capacitores en el `5V` del módulo**, pegados al conector: 1000 µF electrolítico + 2.2 µF + 0.22 µF. Sin ellos, el rizo del buck se ve como barras blancas que bajan, o la pantalla ni se distingue.
- **GND común** entre la S3, el módulo, el buck y la Pi. Sin él, el SSD1963 no contesta (lee `0000` en todo el bus).
- **Resistencia de 4.7 kΩ entre GPIO0 y 3V3**: sin ella, al encender desde el buck la S3 arrancaba en modo descarga (`boot:0x0`).
- En la protoboard, los rieles pueden estar partidos a la mitad: revisar continuidad (siempre **con todo apagado**).
- El pin `5V` de la S3 es solo entrada: el pad `IN-OUT` de la placa está abierto, así que el VBUS del USB no sale por ahí.

**Panel**

- ID por `0xA1`: `01 57 61 01 FF`.
- **Modo 18 bits** (`0xB0` P1 = `0x08`, el valor de Quantum). Los modos de 24 bits (`0x20`, `0x24`) muestran estática en movimiento.
- `0xF0 = 0x03` (interfaz de 16 bits, RGB565). Los comandos y parámetros de 8 bits por un bus de 16 sí funcionan: el driver i80 de IDF 5.5 los expande solo.
- PLL `E2 1E 02 54` engancha (`E4 → 04`).
- Orientación: MADCTL `0x02` con el panel montado al revés.
- Mediciones a 5 MHz: pantalla completa 77.7 ms, ventana 480×270 26.1 ms (coinciden con lo calculado).

**Diferencias con la versión Arduino** (`../`)

| Tema | Aquí (ESP-IDF) | Versión Arduino |
|---|---|---|
| Reloj del bus | 5 MHz (las mediciones de abajo) | 10 MHz (`freq_write` en `pantalla.h`), estable en protoboard |
| Touch | `touch.c` usa T_IRQ (GPIO38); nunca se compiló | Sin IRQ: T_IRQ nunca bajó al tocar, se lee por presión por SPI (LovyanGFX) |
| Orientación | MADCTL `0x02` fijo | `PANTALLA_ROTACION` en `pantalla.h` (0 o 2) |
| Calibración del touch | afín de 3 puntos en NVS | `calibrateTouch` de LovyanGFX, 4 flechas, en NVS |
| Puerto | `COM21` era el CH343 en la laptop del autor | el COM cambia en cada máquina; siempre el CH343 |

**Arranque**

- Si la S3 inicializa la pantalla antes de que el módulo se estabilice (capacitores cargando), la inicialización se pierde. La versión Arduino espera a que el ID conteste antes de llamar a `lcd.init()`.

## Compilar

PowerShell, no Git Bash (las herramientas de IDF rechazan MSYS):

```powershell
cd referencia_espidf
pio run -t upload --upload-port COM21
```

La primera compilación tarda unos 5 minutos (compila ESP-IDF completo).
