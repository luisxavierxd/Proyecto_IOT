# Entrega 1 — dos ESP32 con Blynk

Primera entrega del curso: dos ESP32 (`esp32_1/` y `esp32_2/`) conectadas a Blynk por la Wi-Fi de la escuela (WPA2 Enterprise / PEAP) con **botones cruzados**: el botón de una ESP32 controla a la otra a través de Blynk. La versión que se entregó con la Raspberry Pi está en [`../practica1/`](../practica1/README.md).

## Compilar y subir

Cada carpeta es un proyecto de PlatformIO:

```
cd pruebaBlynk/esp32_1        # o esp32_2
cp include/secrets.example.h include/secrets.h   # y llenarlo: template y token de Blynk, red y usuario
pio run -t upload
pio device monitor
```

`include/secrets.h` no se sube al repo (está en `.gitignore`). Si Blynk no conecta con `Login timeout`, poner `USE_SSL 1` en `src/main.cpp` (puerto 443).
