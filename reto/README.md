# Ductobot — reto final

Robot de inspección de tuberías. Mide **rumbo** (magnetómetro/brújula), **distancia recorrida** (acelerómetro + brújula) y **TDS** (sólidos disueltos en el agua) a lo largo de la tubería; una cámara GoPro manda video a la Raspberry Pi, que corre detección con un Coral.

```
Robot (sensores) ──ESP-NOW──► boya (ESP32) ──► ESP32-S3 "tablet" ──USB CH343──► Raspberry Pi 5
                                               pantalla táctil 5"                InfluxDB + MySQL + Grafana
GoPro ──Wi-Fi──────────────────────────────────────────────────────────────────► (video + Coral)
```

| Carpeta | Dispositivo | Qué hace | Estado |
|---|---|---|---|
| [`esp32-s3/`](esp32-s3/README.md) | ESP32-S3 N16R8 + pantalla SSD1963 800×480 con touch | Dashboard táctil (sensores, Pi, video); reenvía la telemetría a la Pi | Funciona (sensores simulados) |
| [`rasp/`](rasp/README.md) | Raspberry Pi 5 (Ubuntu) | Guarda la telemetría en InfluxDB y MySQL, Grafana, flashea la S3 | Listo para instalar |
| `esp32/` | ESP32 de la boya / robot | Lee los sensores y los manda por ESP-NOW | Pendiente |

## Uso rápido

**1. Pi (una vez):** clonar el repo y correr el instalador.

```bash
git clone git@github.com:luisxavierxd/Proyecto_IOT.git ~/Proyecto_IOT
cd ~/Proyecto_IOT/reto/rasp
./instalar.sh        # la primera vez crea .env: cambiar contraseñas y repetir
```

**2. S3:** conectarla a la Pi por el USB del **CH343** (no el USB nativo) y flashear desde la Pi:

```bash
~/Proyecto_IOT/reto/rasp/flashear.sh
```

La primera vez que arranca pide calibrar el touch (tocar 4 flechas).

**3. Ver los datos.** Desde cualquier máquina de la tailnet (Tailscale), con HTTPS:

| Qué | Dirección |
|---|---|
| **Dashboard web** | **https://pi5-iot.taila98768.ts.net** |
| Grafana | https://pi5-iot.taila98768.ts.net:8443 |

Lo publica `rasp/publicar_tailscale.sh` con `tailscale serve` (solo la tailnet, no es público). Desde la red local o por la IP de Tailscale también se entra directo a cada puerto:

| Qué | Dirección | Usuario |
|---|---|---|
| Dashboard web | `http://<pi>:8088` | sin usuario (solo lectura) |
| Grafana | `http://<pi>:3001` | `admin` / `GF_PASSWORD` |
| InfluxDB | `http://<pi>:8087` | `admin` / `INFLUX_PASSWORD` |
| Adminer (MySQL) | `http://<pi>:8081` | `MYSQL_USER` / `MYSQL_PASSWORD`, servidor `mysql` |
| MySQL directo | `<pi>:3306`, base `ductobot` | igual |

**Actualizar** después de cambios en el repo:

```bash
cd ~/Proyecto_IOT && git pull
sudo systemctl restart ductobot-receptor      # si cambió el receptor
reto/rasp/flashear.sh                         # si cambió la S3
(cd reto/rasp && docker compose up -d --build web)   # si cambió la web
```

## Desarrollo desde una laptop

- Firmware de la S3: [PlatformIO](https://platformio.org/) (Arduino). `cd esp32-s3 && pio run -t upload --upload-port COMxx`, siempre por el CH343.
- El receptor se prueba sin hardware: `python rasp/receptor/receptor.py --simular`.
- **No conectar el USB nativo de la S3 a la laptop**: tumbó Windows dos veces (pantallazo azul).
- Lo que se aprendió del hardware de la pantalla (alimentación, capacitores, pull-up en GPIO0) está en [`esp32-s3/referencia_espidf/README.md`](esp32-s3/referencia_espidf/README.md).
