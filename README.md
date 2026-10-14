# IOT — entregas

Cada entrega tiene tres partes:

```
entregaN/
  esp32_1/   proyecto PlatformIO (ESP32 #1)
  esp32_2/   proyecto PlatformIO (ESP32 #2)
  rasp/      firmware/scripts para la Raspberry Pi
```

Las credenciales (WiFi, Blynk) van en `include/secrets.h` de cada ESP32 (ignorado por git).
Copia `include/secrets.example.h` a `include/secrets.h` y llénalo.

## Compilar / flashear un ESP32

```
cd entrega1/esp32_1
pio run -t upload          # compila y sube
pio device monitor         # monitor serie 115200
pio run -t erase           # borra toda la flash (si está corrupta)
```
