# Práctica 1 — ESP32 + Raspberry Pi + Blynk

Un solo dispositivo Blynk (template `IOT`) compartido por la ESP32 y la Raspberry.
La ESP32 usa la librería Blynk (conexión persistente); la Raspberry usa la API HTTP
con el mismo token, porque Blynk solo admite una conexión de hardware por token.

| Datastream | Widget            | Quién        | Función |
|------------|-------------------|--------------|---------|
| V1         | Slider 0–255      | ESP32 + RPi  | PWM del LED de la ESP32 (GPIO2); la RPi lo usa como intensidad de su LED |
| V2         | LED virtual       | ESP32        | El botón físico lo prende/apaga (toggle) |
| V3         | Label / texto     | ESP32        | "Boton PRESIONADO" / "Boton libre" |
| V4         | Value Display     | RPi → ESP32  | Contador cada 2 s; la ESP32 lo recibe e imprime por serial |
| V5         | Switch 0/1        | RPi          | Prende/apaga el LED en GPIO18 de la RPi con la intensidad de V1 |

## Conexiones

```
ESP32  GPIO34 ── botón ── GND        (pull-up externa 10 kΩ a 3V3; GPIO34 no tiene interna)
ESP32  GPIO2  = LED integrado
RPi    GPIO18 (pin 12) ── 330 Ω ── LED ── GND (pin 14)
```

## ESP32

```
cd practica1/esp32
cp include/secrets.example.h include/secrets.h   # y llénalo
pio run -t upload
pio device monitor
```

## Raspberry Pi (pi5-iot, Ubuntu 24.04, gpiozero + lgpio)

En la Pi la carpeta se llama `~/practica2` (nombre anterior de esta práctica); `blynk-rasp.service` apunta ahí.

```
scp rasp/blynk_rasp.py pi5-iot:~/practica2/
echo BLYNK_AUTH_TOKEN=<token> > ~/practica2/blynk.env
sudo cp rasp/blynk-rasp.service /etc/systemd/system/
sudo systemctl enable --now blynk-rasp
journalctl -u blynk-rasp -f
```

El servicio necesita `WorkingDirectory` escribible: lgpio crea ahí sus archivos de notificación
(sin él falla con `BadPinFactory`).
