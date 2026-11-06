# Práctica 2 — Boya por MQTT con Mosquitto en la Raspberry

La ESP32 de la boya manda sus sensores (MPU6050, brújula HMC5883L/QMC5883L y sonda TDS) por **MQTT** al **Mosquitto** de la Raspberry Pi. La Pi decide un estado (a mano desde la terminal o con un análisis de los sensores) y la boya lo muestra en su **LED integrado (GPIO2)**. Las dos tienen **last will**, así cada una se entera si la otra se cae. Todo el estado de la conexión se ve en el monitor serial de la ESP32 y en la terminal de la Pi.

```
 ESP32 boya ── Wi-Fi ──► Mosquitto (Pi :1883) ◄── boya_mqtt.py (Pi)
   sensores  ──► boya/sensores  ──────────────────► imprime + análisis
   LED GPIO2 ◄── boya/led       ◄─────────────────── terminal o análisis
             ──► boya/led/estado ─────────────────► confirma
   last will ──► boya/estado = offline ───────────► "la boya se cayó"
   ◄──────────── rasp/estado = offline ◄─────────── last will de la Pi
```

## Temas (topics)

| Tema | Quién publica | Contenido | Retenido |
|---|---|---|---|
| `boya/estado` | boya / broker | `online`; `offline` lo publica el **broker** (last will) si la boya se cae | sí |
| `boya/sensores` | boya | JSON cada 1 s (ver abajo) | no |
| `boya/led` | Pi | `prender`, `apagar`, `parpadear` (también `on`/`off`/`1`/`0`) | no |
| `boya/led/estado` | boya | `prendido`, `apagado`, `parpadeando` | sí |
| `rasp/estado` | Pi / broker | `online`; `offline` es el last will de la Pi | sí |

JSON de `boya/sensores`:

```json
{"seq":12,"uptime_s":15,"rssi":-58,"imu_ok":true,"mag_ok":true,"tds_ok":true,
 "rumbo":143.2,"inclinacion":3.1,"ax":0.02,"ay":-0.05,"az":0.99,
 "velocidad":0.00,"distancia":0.00,"tds":312,"tds_mv":410,"led":"apagado"}
```

`*_ok = false` quiere decir que ese sensor no contestó al arrancar; el análisis lo ignora.

## Last will

Al conectarse, la boya le deja al broker un mensaje "testamento": `boya/estado = offline` (QoS 1, retenido). Con `keepalive = 5 s`, si el broker no sabe nada de la boya en ~7.5 s (se desconectó, se quedó sin Wi-Fi, se reinició) lo publica por ella. Si la boya se despide bien (DISCONNECT), el broker **no** lo publica.

Para la demo, en el monitor serial de la ESP32:

- `caer`: cierra el socket sin despedirse → en la Pi sale `LAST WILL: la boya se cayó` y la boya se reconecta sola a los 5 s.
- `salir`: desconexión limpia → no hay last will.
- O simplemente desconectar la boya de la corriente.

La Pi hace lo mismo con `rasp/estado`: si se mata `boya_mqtt.py` (Ctrl+Z y `kill -9`, o se desconecta la Pi), la boya imprime `la Raspberry esta offline <- last will de la Pi`.

## Análisis automático (modo `auto`, el de arranque)

| Estado | Condición | LED de la boya |
|---|---|---|
| normal | TDS ≤ 500 ppm e inclinación ≤ 20° | apagado |
| alerta | TDS > 500 ppm o inclinación > 20° | parpadeando |
| peligro | TDS > 900 ppm o inclinación > 45° | prendido |

Solo manda algo a la boya cuando el estado cambia. Para probarlo sin agua: inclinar la boya más de 20° y 45°.

## Conexiones (boya)

| Sensor | ESP32 |
|---|---|
| MPU6050 + brújula (I2C) | SDA = GPIO21, SCL = GPIO22, 3V3, GND |
| Sonda TDS (salida analógica) | GPIO34 |
| LED de estado | GPIO2 (el LED azul integrado, no hay que conectar nada) |

Mismo cableado que la boya del reto ([`reto/esp32/docs/esquematico_boya.png`](../reto/esp32/docs/esquematico_boya.png)).

## ESP32

```
cd practica2/esp32
cp include/secrets.example.h include/secrets.h   # Wi-Fi y la IP de la Pi
pio run -t upload
pio device monitor
```

`MQTT_HOST` es la IP de la Pi **en la misma red que la boya** (`hostname -I` en la Pi, la primera). La IP de Tailscale (100.x) no sirve: la ESP32 no está en la tailnet.

## Raspberry Pi

Instalar (una vez; instala `mosquitto`, `mosquitto-clients` y un venv con `paho-mqtt`):

```
scp -r rasp iot@pi5-iot:practica2-mqtt
ssh iot@pi5-iot
cd ~/practica2-mqtt && ./instalar.sh
```

`mosquitto/practica2.conf` se copia a `/etc/mosquitto/conf.d/`: abre el puerto 1883 a la red (Mosquitto 2 por defecto solo escucha en localhost), sin contraseña, y registra cada conexión.

Correr:

```
cd ~/practica2-mqtt && .venv/bin/python boya_mqtt.py
```

Comandos en la terminal:

| Comando | Qué hace |
|---|---|
| `prender` / `apagar` / `parpadear` | manda ese estado al LED de la boya y pasa a modo manual |
| `auto` / `manual` | activa / desactiva el análisis |
| `ver` | oculta o muestra cada lectura (para escribir más cómodo) |
| `estado` | resumen: broker, boya online/offline, LED, última lectura |
| `salir` | se despide (publica `rasp/estado = offline` a mano, sin last will) |

Otras formas de ver el MQTT en la Pi:

```
sudo journalctl -u mosquitto -f                # conexiones, desconexiones y timeouts del broker
mosquitto_sub -v -t '#'                        # todo lo que pasa por el broker
mosquitto_pub -t boya/led -m parpadear         # mandar un estado sin el programa
```

## Problemas comunes

| Síntoma (monitor serial) | Causa |
|---|---|
| `fallo: -2 = no se pudo abrir la conexion TCP` | IP de la Pi mal, Mosquitto apagado (`systemctl status mosquitto`), o la red aísla a los clientes entre sí: probar con un hotspot del celular con la Pi y la boya conectadas |
| `[WiFi] no conecto` | credenciales; en la red Tec deben estar `WIFI_IDENTITY` y `WIFI_USERNAME` |
| La Pi nunca muestra `offline` | el keepalive tarda ~7.5 s; con `salir` es normal que no salga (desconexión limpia) |
