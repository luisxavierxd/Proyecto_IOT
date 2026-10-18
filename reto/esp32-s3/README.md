# ESP32-S3: tablet de Ductobot

Pantalla táctil de 5" (SSD1963, 800×480) con el dashboard del sistema: sensores del robot, estado de la Raspberry Pi y ventana de video.

Sensores del robot que se muestran (llegan por la boya):

- **Magnetómetro (brújula) + acelerómetro:** rumbo, velocidad y distancia recorrida dentro de la tubería.
- **TDS:** sólidos disueltos en ppm (verde < 600, ámbar 600–900, rojo > 900). La gráfica de abajo es el perfil de TDS contra la distancia recorrida.
- No hay medidor de batería por ahora.

**Stack:** Arduino (core 3.x, pioarduino) + [LovyanGFX](https://github.com/lovyan03/LovyanGFX) (pantalla y touch) + [LVGL 9](https://docs.lvgl.io/9.2/) (interfaz).

## Archivos

| Archivo | Qué es |
|---|---|
| `include/pantalla.h` | Pines y configuración de la pantalla y el touch |
| `include/estado.h` | Los datos que muestra el dashboard (una sola estructura) |
| `src/simulacion.cpp` | Llena `estado` con datos falsos mientras no hay datos reales |
| `src/ui.cpp` | El dashboard (pantallas Estado y Video; umbrales de TDS arriba del archivo) |
| `src/main.cpp` | `setup()` / `loop()`: arranque, calibración del touch, LVGL |
| `referencia_espidf/` | Primera versión en ESP-IDF y **todo lo que se aprendió del hardware**: leer su README |

Para conectar datos reales: llenar `estado` desde la Pi o la boya y poner `USAR_SIMULACION 0` en `main.cpp`. Los botones de la pantalla Video llaman a `ui_boton_presionado()` en `main.cpp`.

## Conexiones

| Módulo | ESP32-S3 |
|---|---|
| DB0–DB7 | 4, 5, 6, 7, 15, 16, 17, 18 |
| DB8–DB15 | 8, 3, 9, 10, 11, 12, 13, 14 |
| WR / RS / CS / REST / RD | 39 / 40 / 41 / 42 / 48 |
| T_CLK / T_DIN / T_DO / T_CS | 47 / 21 / 1 / 2 (T_IRQ no se usa) |
| `3.3V` | 3V3 de la S3 |
| `5V` y `LED_A` | 5 V del buck, con **1000 µF + 2.2 µF + 0.22 µF** pegados al conector |
| GND | común a todo (S3, módulo, buck, Pi) |

En la S3: **resistencia de 4.7 kΩ entre GPIO0 y 3V3**. No usar 0, 45, 46 ni 35–37.

## Compilar y subir

Por el USB del **CH343** (no el USB nativo):

```
pio run -t upload --upload-port COMxx
pio device monitor -p COMxx
```

## Uso

- **Primera vez:** pide calibrar el touch (tocar la punta de 4 flechas). Queda guardado.
- **Recalibrar:** mantener presionado el reloj (arriba a la derecha) 3 s, o tener el dedo en la pantalla al encender.
- **Rotación:** `PANTALLA_ROTACION` en `pantalla.h` (0 o 2). Al cambiarla, el touch se recalibra solo.
- El touch es **resistivo**: funciona por presión (uña o stylus).
