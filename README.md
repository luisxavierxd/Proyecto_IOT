# IOT — Ductobot y prácticas del curso

Proyectos del curso de Internet de las Cosas (TC1004B). El principal es el reto final, **Ductobot**.

## Ductobot

Inspección de tuberías con una **boya** que flota dentro del tubo midiendo rumbo, distancia recorrida y sólidos disueltos (TDS), con una **GoPro** al frente. Su ESP32 manda los datos por ESP-NOW a una **tablet ESP32-S3** con pantalla táctil de 5", y una **Raspberry Pi 5** los guarda en InfluxDB y MySQL, detecta fugas en el video (filtro de visión con OpenCV y YOLOv8 en un Coral), registra cada fuga con su metro y su foto, y publica Grafana y un dashboard web. Se presentó en **Expo Ingenierías el 2 de diciembre de 2026**.

- **Documentación del sistema:** [`reto/README.md`](reto/README.md)
- **Fotos, presentaciones y video de la entrega:** [`reto/entrega/`](reto/entrega/README.md)
- **Plan, gates y rúbrica:** [`reto/ROADMAP.md`](reto/ROADMAP.md)
- **Manual del operador:** [`reto/docs/MANUAL_OPERADOR.md`](reto/docs/MANUAL_OPERADOR.md)
- **Demo del dashboard, siempre disponible:** https://luisxavierxd.github.io/Proyecto_IOT/ (datos simulados en el navegador, sin la Pi)
- **Dashboard público (solo lectura):** https://ductobot.dev, responde cuando la Pi está prendida

## Carpetas

| Carpeta | Qué es |
|---|---|
| [`reto/`](reto/README.md) | **Reto final: Ductobot.** `esp32/` (boya), `esp32-s3/` (tablet), `rasp/` (servidor en la Raspberry Pi 5: receptor, bases, Grafana, web, video y detector), `docs/` (manual y pruebas), `entrega/` (fotos y presentaciones) |
| [`practica2/`](practica2/README.md) | Práctica 2: sensores de la boya por MQTT a Mosquitto en la Pi, last will y LED controlado desde la Pi |
| [`practica1/`](practica1/README.md) | Práctica 1: ESP32 y Raspberry Pi compartiendo un dispositivo de Blynk |
| [`pruebaBlynk/`](pruebaBlynk/README.md) | Entrega 1: dos ESP32 con Blynk y botones cruzados |

Cada proyecto se separa por dispositivo (`esp32-s3/`, `esp32/`, `rasp/`, …); cada carpeta de firmware es un proyecto de PlatformIO con Arduino.

## Credenciales

Nunca se suben al repo:

- ESP32: `include/secrets.h` (copiar `include/secrets.example.h`).
- Raspberry Pi: `.env` (copiar `.env.example`).
- Tokens de Tailscale y Cloudflare: se quedan en la Pi.

## Compilar / flashear un ESP32

```
cd <proyecto>/<dispositivo>
pio run -t upload          # compila y sube
pio device monitor         # monitor serie (la velocidad sale de platformio.ini)
pio run -t erase           # borra toda la flash (si está corrupta)
```

La tablet del reto se flashea desde la Pi con `reto/rasp/flashear.sh`; ver [`reto/esp32-s3/README.md`](reto/esp32-s3/README.md#compilar-y-subir).

## Licencia

[PolyForm Strict 1.0.0](LICENSE): se permite usar el código para fines no comerciales (estudio, investigación, uso personal), pero **no distribuirlo ni modificarlo** sin permiso del autor.

### Partes de terceros

Estas partes conservan su propia licencia; la de arriba no las cambia:

| Qué | Dónde | Licencia |
|---|---|---|
| Letra Open Sans, convertida para LVGL | `reto/esp32-s3/src/fuentes/` | SIL Open Font License 1.1 |
| Modelo YOLOv8 del detector, entrenado con Ultralytics y un dataset público de Roboflow | `reto/rasp/modelos/fugas_edgetpu.tflite.desactivado` | AGPL-3.0 (Ultralytics) y la licencia del dataset |
| Parche del driver AIC8800 (de radxa-pkg/aic8800#115) | `reto/rasp/video/aic8800dc-mcu.patch` | GPL-2.0, como el driver |
| Librerías que descarga PlatformIO, npm o pip (LVGL, LovyanGFX, ArduinoJson, JPEGDEC, React, Caddy, OpenCV…) | no vienen en el repo | la de cada una |
