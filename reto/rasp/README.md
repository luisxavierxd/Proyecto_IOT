# Raspberry Pi 5: servidor de Ductobot

Recibe la telemetría del robot desde la tablet (ESP32-S3), la guarda en **InfluxDB y MySQL** al mismo tiempo y la muestra en **Grafana** y en un **dashboard web propio** (`web/`, puerto 8088). También flashea la S3. Basado en el `localDashboard` de [TelemetryStack](https://github.com/luisxavierxd/TelemetryStack) y en el enlace serial de ELYOS_ADC.

```
Robot ──ESP-NOW──► boya ──► S3 (tablet) ──USB CH343, JSON──► receptor.py ──► InfluxDB :8087 ──► Grafana :3001
                                ▲                                 │      └──► MySQL    :3306 ──► Grafana / Adminer :8081
                                └──── estado de la Pi cada 1 s ───┘
```

## Archivos

| Archivo | Qué es |
|---|---|
| `docker-compose.yml` | InfluxDB, MySQL, Grafana, Adminer y la web |
| `web/` | Dashboard web de Ductobot (React + Caddy, puerto 8088); ver `web/README.md` |
| `.env.example` | Contraseñas y opciones; se copia a `.env` (no se sube al repo) |
| `receptor/receptor.py` | Lee la S3, escribe en las dos bases y le manda el estado de la Pi |
| `receptor/escritores.py` | Escritura a Influx y MySQL; si una base se cae, guarda en memoria y reintenta |
| `receptor/reconexion.py` | Puerto serie que se reabre solo (de ELYOS_ADC) |
| `receptor/estado_pi.py` | Temperatura, internet, Tailscale y Coral de la Pi; estado de la cámara |
| `video/video.py` | Video de la GoPro (MJPEG en :8090) y detector de fugas en el Coral |
| `video/conectar_gopro.sh` | Conecta la Pi a la Wi-Fi de la GoPro por el adaptador USB |
| `modelos/` | Modelo del detector (no viene en el repo; ver `modelos/README.md`) |
| `mysql/init/02_fugas.sql` | Tabla `fugas` (distancia, origen, confianza, TDS, foto) |
| `mysql/init/01_esquema.sql` | Tablas `telemetria`, `estado_pi`, `eventos` y vistas `resumen_corridas`, `tds_por_metro` |
| `grafana/provisioning/` | Las dos fuentes de datos y dos dashboards iguales: uno con Influx y otro con MySQL |
| `instalar.sh` | Instala todo (Docker + servicios del receptor y del video) |
| `publicar_tailscale.sh` | Publica la web y Grafana por HTTPS en la tailnet (`tailscale serve`) |
| `flashear.sh` | Compila y flashea la S3 desde la Pi |

## Instalar

Requisitos: Docker con `docker compose`, Python 3 con `venv` y el repo clonado en la Pi (llave de solo lectura, ver abajo).

```bash
git clone git@github.com:luisxavierxd/Proyecto_IOT.git ~/Proyecto_IOT
cd ~/Proyecto_IOT/reto/rasp
./instalar.sh        # la primera vez crea .env y se detiene: cambiar contraseñas
./instalar.sh
```

Queda corriendo solo al prender la Pi. Log del receptor: `journalctl -u ductobot-receptor -f`.

| Qué | Dirección |
|---|---|
| Dashboard web | `http://<pi>:8088` |
| Grafana | `http://<pi>:3001` |
| InfluxDB | `http://<pi>:8087` |
| Adminer (MySQL) | `http://<pi>:8081` |

Si cambia la web: `docker compose up -d --build web`.

**Para toda la tailnet (HTTPS):** `./publicar_tailscale.sh` (lo corre `instalar.sh`) publica la web en `https://<pi>.<tailnet>.ts.net` y Grafana en `:8443` con `tailscale serve`, igual que en ELYOS_ADC. Requisito, una vez: el dueño de la tailnet habilita **Serve / HTTPS Certificates** en la consola de Tailscale. En la Pi de Ductobot: **https://pi5-iot.taila98768.ts.net**.

## Video y fugas

La GoPro Hero 4 se conecta a la Pi por un **segundo adaptador Wi-Fi** (USB); `wlan0` se queda con internet. `video/video.py` (servicio `ductobot-video`) le pide la vista previa (432×240), la decodifica con ffmpeg, la pasa por el detector del Coral si hay modelo y la sirve como MJPEG en `:8090` (la web la muestra a través de su Caddy en `/video/`).

Cada **fuga** queda en InfluxDB (`fugas`) y MySQL (tabla `fugas`) con la **distancia del robot** en ese momento, la hora y una foto (`video/fotos/`). Se registra por:

| Origen | Cuándo |
|---|---|
| `camara` | el detector ve una fuga (necesita modelo, ver `modelos/README.md`) |
| `tds` | el TDS pasa de 900 ppm (la siguiente, hasta que baje de 850 y vuelva a subir) |
| `manual` | botón **Marcar fuga** de la tablet o de la web |

La tablet muestra cuántas fugas van y a qué distancia está la última.

GoPro: red y clave en `.env` (`GOPRO_SSID`, `GOPRO_PASSWORD`). Con una Hero 4 recién reseteada, ver las instrucciones en `video/conectar_gopro.sh`. En la cámara: **Wireless → GoPro App**.

## Flashear la S3 desde la Pi

```bash
cd ~/Proyecto_IOT && git pull
reto/rasp/flashear.sh
```

Detiene el receptor, compila `../esp32-s3` y lo sube por el CH343, y vuelve a prender el receptor. La primera vez instala PlatformIO en `reto/pio-venv/` (ignorado por git).

## Acceso de la Pi al repo

La Pi baja el código con una **deploy key** de solo lectura (`~/.ssh/id_ed25519_repo`), agregada en GitHub → Settings → Deploy keys del repo. En `~/.ssh/config` de la Pi:

```
Host github.com
    IdentityFile ~/.ssh/id_ed25519_repo
```

## Protocolo con la S3

Una línea de JSON por mensaje a 115200 baudios. Detalle en `esp32-s3/src/enlace_pi.cpp`.

| Dirección | Mensaje | Cada |
|---|---|---|
| S3 → Pi | `{"t":"tel","seq":..,"boya":1,"dist":..,"vel":..,"rumbo":..,"tds":..,"alarma":0,"rssi":..,"perd":..}` | 500 ms |
| S3 → Pi | `{"t":"cmd","boton":"captura","activo":0}` | al tocar un botón |
| Pi → S3 | `{"t":"pi","gopro":0,"coral":1,"inet":1,"tailscale":1,"fps":0,"temp":52.1,"det":0}` | 1 s (si deja de llegar, la S3 muestra "PI SIN ENLACE") |

El receptor abre el puerto con **DTR y RTS apagados**: si no, el auto-reset del CH343 reinicia la S3 cada vez que se abre.

## Probar sin la S3

```bash
cd receptor && venv/bin/python receptor.py --simular
```

(Detener antes el servicio: `sudo systemctl stop ductobot-receptor`.)

## SQL

Cada arranque del receptor es una **corrida** (columna `corrida`, por defecto la fecha y hora). Consultas útiles:

```sql
SELECT * FROM resumen_corridas ORDER BY inicio DESC;
SELECT * FROM tds_por_metro WHERE corrida = '20261018-170000' ORDER BY metro;
SELECT ts, tds_ppm FROM telemetria WHERE tds_ppm > 900 ORDER BY ts DESC LIMIT 20;
```
