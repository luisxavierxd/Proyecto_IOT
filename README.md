# IOT

Proyectos del curso de IoT.

| Carpeta | Qué es |
|---|---|
| [`reto/`](reto/README.md) | **Reto final: Ductobot**, robot de inspección de tuberías (ESP32-S3 con pantalla táctil, Raspberry Pi 5 con InfluxDB/MySQL/Grafana) |
| [`practica1/`](practica1/README.md) | Práctica 1 |
| [`practica2/`](practica2/README.md) | Práctica 2: sensores de la boya por MQTT a Mosquitto en la Pi, last will y LED controlado desde la Pi |
| `pruebaBlynk/` | Entrega 1: dos ESP32 con Blynk y botones cruzados |

Cada proyecto se separa por dispositivo (`esp32-s3/`, `esp32/`, `rasp/`, …); cada carpeta de firmware es un proyecto de PlatformIO.

## Credenciales

Nunca se suben al repo:

- ESP32: `include/secrets.h` (copiar `include/secrets.example.h`).
- Raspberry Pi: `.env` (copiar `.env.example`).

## Compilar / flashear un ESP32

```
cd <proyecto>/<dispositivo>
pio run -t upload          # compila y sube
pio device monitor         # monitor serie 115200
pio run -t erase           # borra toda la flash (si está corrupta)
```

## Licencia

[PolyForm Strict 1.0.0](LICENSE): se permite usar el código para fines no comerciales (estudio, investigación, uso personal), pero **no distribuirlo ni modificarlo** sin permiso del autor.
