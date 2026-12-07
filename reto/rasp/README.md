# rasp/ — Raspberry Pi 5: servidor de Ductobot

**Propósito:** recibir la telemetría de la boya desde la tablet (ESP32-S3), guardarla en **InfluxDB y MySQL** al mismo tiempo, recibir el video de la **GoPro**, registrar las **fugas** y publicar **Grafana** y el **dashboard web** para todo el equipo por Tailscale. También compila y flashea la S3.

**Estado (versión final):** instalado y funcionando en `pi5-iot`. Receptor, bases, Grafana, web, video de la GoPro (también a la pantalla de la tablet), detectores de fugas (filtro de hoyos para la demo y YOLOv8 en el Coral), registro de fugas, respaldos diarios, `check.sh`, publicación por Tailscale y versión pública de solo lectura en https://ductobot.dev.

| | |
|---|---|
| Entradas | S3 por USB (CH343, `/dev/ttyACM0`, JSON por línea); GoPro HERO4 por un segundo adaptador Wi-Fi; Coral USB; botón Marcar fuga de la web |
| Salidas | InfluxDB (bucket `ductobot`) y MySQL (base `ductobot`); Grafana; web; video MJPEG; fotos de fugas en `video/fotos/`; estado de la Pi y cuadros de video a la S3 |
| Depende de | Raspberry Pi 5 con Ubuntu 24.04, Docker con `docker compose`, Python 3 con `venv`, ffmpeg, NetworkManager (`nmcli`), Tailscale; `cloudflared` para ductobot.dev |

Basado en el `localDashboard` de [TelemetryStack](https://github.com/luisxavierxd/TelemetryStack) (bases, Grafana, web) y en el enlace serial de ELYOS_ADC (reconexión del puerto).

## En palabras simples

La Pi es la "computadora central" del proyecto. En ella corren dos tipos de programas:

- **Servicios de systemd** (programas normales de Linux que arrancan solos al prender la Pi):
  - `ductobot-receptor` lee lo que manda la tablet por el cable USB, lo guarda en las dos bases y le contesta a la tablet con el estado de la Pi. Corre fuera de Docker porque usa el puerto USB y hay que poder detenerlo para flashear la S3.
  - `ductobot-video` se conecta a la GoPro, recibe su video, lo pasa por el detector del Coral y lo sirve como video para el navegador.
- **Contenedores de Docker** (cada uno es una "caja" con un programa ya instalado y configurado; se prenden todos con `docker compose up -d`): InfluxDB, MySQL, Grafana, Adminer y la web.

La Pi tiene **dos Wi-Fi**: la integrada (`wlan0`) se conecta a la red de la casa para tener internet y Tailscale, y un **adaptador USB** (TP-Link Archer TX1U Nano) se conecta a la Wi-Fi propia de la GoPro. Linux no trae el driver de ese adaptador: lo instala `video/instalar_tx1u.sh`. Así la cámara y el internet funcionan al mismo tiempo.

**Tailscale** hace que las laptops y celulares del equipo vean a la Pi como si estuvieran en la misma red, desde cualquier lugar, y `tailscale serve` publica la web y Grafana con HTTPS solo dentro de esa red.

## Arquitectura

```mermaid
flowchart LR
    subgraph usb["Dispositivos USB"]
        ch343["S3 por el CH343<br/>/dev/ttyACM0"]
        coral["Coral USB Edge TPU<br/>1a6e:089a"]
        wifi2["Adaptador Wi-Fi USB<br/>wlxc03a55a128bb<br/>TP-Link TX1U Nano"]
    end
    subgraph host["Ubuntu 24.04, pi5-iot"]
        subgraph sysd["systemd"]
            rx["ductobot-receptor<br/>receptor/receptor.py"]
            vid["ductobot-video<br/>video/video.py :8090"]
            tsd["tailscaled<br/>serve :443 y :8443"]
        end
        subgraph dock["Docker compose: ductobot"]
            influx[("ductobot-influx<br/>8087 a 8086")]
            mysql[("ductobot-mysql<br/>3306")]
            graf["ductobot-grafana<br/>3001 a 3000"]
            adm["ductobot-adminer<br/>8081 a 8080"]
            web["ductobot-web, Caddy<br/>8088 a 80"]
        end
        wlan0["wlan0<br/>red de la casa, internet"]
        eth0["eth0<br/>link-local, cable directo a laptop"]
    end
    gopro["GoPro HERO4, en la boya<br/>10.5.5.9"]
    nav["Navegadores en la tailnet"]

    ch343 <-->|"JSON t=tel, t=cmd y t=pi"| rx
    gopro -- "Wi-Fi ductobot-gopro<br/>la Pi es 10.5.5.100" --> wifi2
    wifi2 -- "MPEG-TS por UDP 8554" --> vid
    vid --> coral
    rx -- "GET /estado<br/>POST /captura" --> vid
    rx --> influx
    rx --> mysql
    influx --> graf
    mysql --> graf
    mysql --> adm
    web -- "POST /api/v2/query" --> influx
    web -- "/video/ a host.docker.internal:8090" --> vid
    tsd -- "https :443" --> web
    tsd -- "https :8443" --> graf
    wlan0 --- tsd
    tsd --> nav
```

| Qué | Tipo | Puerto en la Pi | Notas |
|---|---|---|---|
| `ductobot-receptor` | systemd | — | `journalctl -u ductobot-receptor -f` |
| `ductobot-video` | systemd | 8090 | `journalctl -u ductobot-video -f` |
| `ductobot-influx` | Docker, `influxdb:2.7` | 8087 | bucket `ductobot`, org `INFLUX_ORG` |
| `ductobot-mysql` | Docker, `mysql:8.4` | 3306 | base `ductobot`, horas en UTC |
| `ductobot-grafana` | Docker, `grafana/grafana:11.4.0` | 3001 | dos dashboards: Ductobot (InfluxDB) y Ductobot (MySQL) |
| `ductobot-adminer` | Docker, `adminer:4.8.1` | 8081 | servidor `mysql` |
| `ductobot-web` | Docker, se construye de `web/` | 8088 | ver [`web/README.md`](web/README.md) |
| `tailscale serve` | Tailscale | 443 → 8088, 8443 → 3001 | solo la tailnet |
| `cloudflared` | systemd | — | túnel de Cloudflare: https://ductobot.dev → `localhost:8088`, versión de solo lectura |

### Red

| Interfaz | Conecta a | Para qué |
|---|---|---|
| `wlan0` (Wi-Fi integrada) | red de la casa / laboratorio | internet y Tailscale |
| `wlxc03a55a128bb` (adaptador USB TP-Link Archer TX1U Nano) | Wi-Fi de la GoPro `ductobot-gopro` | video. Conexión de NetworkManager `gopro` con `never-default`: no se vuelve la ruta a internet |
| `eth0` | cable directo a una laptop | respaldo con dirección link-local (169.254.x.x) si no hay Wi-Fi |
| Tailscale | tailnet IOT | `pi5-iot.taila98768.ts.net`, IP `100.99.190.38` |

## Archivos

| Archivo | Qué es |
|---|---|
| `docker-compose.yml` | InfluxDB, MySQL, Grafana, Adminer y la web |
| `.env.example` | Plantilla de contraseñas y opciones; se copia a `.env` (no se sube al repo) |
| `instalar.sh` | Instala todo: venvs, ffmpeg, Wi-Fi de la GoPro, Docker, servicios, Tailscale. Se puede repetir |
| `flashear.sh` | Compila y flashea la S3 desde la Pi |
| `check.sh` | Revisión antes de una prueba: servicios, contenedores, voltaje, temperatura, S3, Coral, GoPro, boya y red en verde/rojo |
| `respaldar.sh`, `restaurar.sh` | Respaldo de MySQL, InfluxDB y fotos (diario a las 3:00 con `ductobot-respaldo.timer`, se quedan 7) y su restauración; `restaurar.sh <carpeta> --prueba` comprueba un respaldo sin tocar los datos |
| `publicar_tailscale.sh` | Publica la web y Grafana por HTTPS en la tailnet |
| `ductobot-receptor.service`, `ductobot-video.service`, `ductobot-respaldo.service` | Plantillas de systemd (`instalar.sh` pone usuario y ruta); `ductobot-respaldo.timer` dispara el respaldo |
| `receptor/receptor.py` | Lee la S3, escribe en las dos bases, reglas de fugas, manda el estado de la Pi |
| `receptor/escritores.py` | Escritura a Influx y MySQL con búfer en memoria si una base se cae |
| `receptor/reconexion.py` | Puerto serie que se reabre solo (de ELYOS_ADC) |
| `receptor/estado_pi.py` | Temperatura, internet, Tailscale, Coral y estado de la cámara |
| `video/` | Video de la GoPro y detector; ver [`video/README.md`](video/README.md) |
| `modelos/` | Modelo YOLOv8 del detector, guardado desactivado; ver [`modelos/README.md`](modelos/README.md) |
| `mysql/init/01_esquema.sql` | Tablas `telemetria`, `estado_pi`, `eventos`; vistas `resumen_corridas`, `tds_por_metro` |
| `mysql/init/02_fugas.sql` | Tabla `fugas` |
| `mysql/DICCIONARIO_DE_DATOS.txt` | Qué significa cada columna de cada tabla, con consultas de ejemplo |
| `grafana/provisioning/` | Fuentes de datos (InfluxDB y MySQL) y los dos dashboards |
| `web/` | Dashboard web propio (React + Caddy) |

## El receptor

```mermaid
flowchart TB
    inicio["Arranque<br/>lee ../.env, corrida = fecha y hora"] --> abrir["Abrir el CH343<br/>busca USB 1a86, DTR y RTS apagados"]
    abrir -- "falla" --> espera["Reintenta: 0.5 s, 1 s, 2 s... hasta 5 s"]
    espera --> abrir
    abrir -- "abierto" --> leer["Leer líneas"]
    leer --> tipo{"¿Es JSON?"}
    tipo -- "no" --> logs3["Solo al log<br/>con prefijo s3"]
    tipo -- "t=tel" --> tel["Escribe telemetria<br/>en Influx y MySQL"]
    tel --> regla{"¿TDS arriba de 900<br/>y no estaba en zona?"}
    regla -- "sí" --> fuga["registrar_fuga tds"]
    tipo -- "t=cmd" --> cmd["Escribe eventos"]
    cmd -- "boton captura" --> fugam["registrar_fuga manual"]
    leer --> cada1["Cada 1 s"]
    cada1 --> est["Lee estado de la Pi y GET /estado del video"]
    est -- "evento nuevo" --> fugac["registrar_fuga camara o manual web"]
    est --> manda["Manda t=pi a la S3<br/>con fugas y fuga_m"]
    est --> guarda["Escribe estado_pi"]
    est --> reint["Reintenta lo pendiente en las bases"]
```

- **Puerto:** busca solo el CH343 (USB `1a86:xxxx`) o usa `PUERTO` de `.env`. Lo abre con **DTR y RTS apagados**: si no, el auto-reset del CH343 reinicia la S3 (o la deja en modo descarga) cada vez que se abre.
- **Reconexión:** si se desconecta el USB, sigue vivo y reintenta con espera creciente (0.5 s a 5 s). Cada 30 s escribe en el log que está esperando a la S3.
- **Base caída:** cada escritor guarda hasta **1000** puntos en memoria y reintenta cada **5 s**; al volver escribe todo lo pendiente. El receptor nunca se detiene por una base.
- **Corrida:** un recorrido del tubo. Empieza al arrancar el receptor (`--corrida` para ponerle nombre) o con el botón **Nueva corrida** de la tablet (mantener 1 s), que además pone en 0 la distancia de la boya. El evento `corrida` queda en la corrida que se cierra.
- **Detección:** el botón de la tablet llama a `POST /deteccion?on=0|1` del servicio de video (solo desde la Pi; Caddy no lo deja pasar).
- **Fugas:**

| Regla | Valor |
|---|---|
| Fuga por TDS | al pasar de **900 ppm** (`TDS_FUGA`); se rearma al bajar de **850 ppm** (`TDS_SALIDA`). Solo si la boya está bien |
| Fuga por cámara | evento del servicio de video (uno por fuga cuando aparece); con el modelo, dentro de **0.3 m** (`MISMA_FUGA_M`) de la anterior por cámara cuenta como la misma. Con `DETECTOR=filtro` (demo) el radio es **8 cm** (`MISMA_FUGA_FILTRO_M`); con la boya apagada no se junta por distancia (la distancia se queda fija), solo aplica el mínimo de 3 s del video |
| Fuga manual | botón **Marcar fuga** de la tablet (`t=cmd`, `boton=captura`) o de la web (evento del servicio de video) |
| Eventos viejos | los eventos de video de antes de arrancar el receptor se ignoran |
| Foto | el receptor pide `POST /captura?interno=1` al servicio de video; sin video, la fuga se registra sin foto |

## Modelo de datos

### InfluxDB (bucket `ductobot`)

Todos los puntos llevan los tags `corrida` y `equipo=ductobot`. Los campos que no llegan no se escriben.

| Measurement | Tags extra | Campos | Cada |
|---|---|---|---|
| `telemetria` | — | `seq`, `boya_ok`, `distancia_m`, `velocidad_ms`, `rumbo_deg`, `tds_ppm`, `alarma`, `rssi_dbm`, `perdidas_pct` | 500 ms |
| `estado_pi` | — | `temp_cpu`, `internet`, `tailscale`, `gopro`, `coral`, `fps_inferencia`, `detecciones` | 1 s |
| `eventos` | `boton` | `activo` | al tocar un botón |
| `fugas` | `origen` (`camara` \| `tds` \| `manual`) | `distancia_m`, `confianza`, `tds_ppm`, `foto` | al registrar una fuga |

### MySQL (base `ductobot`)

Mismos datos en tablas, con la columna `corrida`. Las horas (`ts`, `DATETIME(3)`) están en **UTC**. `mysql/init/` corre solo la primera vez (volumen vacío); la tabla `fugas` además la crea el receptor si falta.

```mermaid
erDiagram
    corrida ||--o{ telemetria : "tiene"
    corrida ||--o{ estado_pi : "tiene"
    corrida ||--o{ eventos : "tiene"
    corrida ||--o{ fugas : "tiene"
    corrida {
        varchar corrida "no es tabla: fecha y hora del arranque del receptor"
    }
    telemetria {
        bigint id PK
        datetime ts
        varchar corrida
        int seq
        tinyint boya_ok
        float distancia_m
        float velocidad_ms
        float rumbo_deg
        float tds_ppm
        tinyint alarma
        smallint rssi_dbm
        float perdidas_pct
    }
    estado_pi {
        bigint id PK
        datetime ts
        varchar corrida
        float temp_cpu
        tinyint internet
        tinyint tailscale
        tinyint gopro
        tinyint coral
        float fps_inferencia
        int detecciones
    }
    eventos {
        bigint id PK
        datetime ts
        varchar corrida
        varchar boton
        tinyint activo
    }
    fugas {
        bigint id PK
        datetime ts
        varchar corrida
        varchar origen "camara, tds o manual"
        float distancia_m
        float confianza "0 a 1"
        float tds_ppm
        varchar foto "archivo en video/fotos/"
    }
```

| Vista | Qué da |
|---|---|
| `resumen_corridas` | Por corrida: inicio, fin, distancia máxima, TDS promedio y máximo, muestras en alarma, total de muestras |
| `tds_por_metro` | Por corrida y metro de tubería (`FLOOR(distancia_m)`): TDS promedio y máximo, solo con la boya bien |

### Consultas útiles

En Adminer (`http://<pi>:8081`) o con `docker exec -it ductobot-mysql mysql -u ductobot -p ductobot`:

```sql
-- Corridas, de la más nueva a la más vieja
SELECT * FROM resumen_corridas ORDER BY inicio DESC;

-- Perfil de TDS de una corrida
SELECT * FROM tds_por_metro WHERE corrida = '20261018-170000' ORDER BY metro;

-- Últimas muestras con TDS alto
SELECT ts, distancia_m, tds_ppm FROM telemetria WHERE tds_ppm > 900 ORDER BY ts DESC LIMIT 20;

-- Fugas de la última corrida, en orden por metro
SELECT ts, origen, ROUND(distancia_m, 2) AS metro, confianza, tds_ppm, foto
FROM fugas
WHERE corrida = (SELECT MAX(corrida) FROM fugas)
ORDER BY distancia_m;

-- Cuántas fugas de cada origen por corrida
SELECT corrida, origen, COUNT(*) AS fugas FROM fugas GROUP BY corrida, origen ORDER BY corrida DESC;

-- Temperatura máxima de la Pi por corrida
SELECT corrida, MAX(temp_cpu) AS temp_max FROM estado_pi GROUP BY corrida;
```

Las fotos se ven en `http://<pi>:8090/fotos/<foto>` (o en la web, panel Fugas).

## Instalar

Requisitos: Docker con `docker compose`, Python 3 con `venv`, Tailscale con sesión iniciada y el repo clonado (con la deploy key, ver abajo).

```bash
git clone git@github.com:luisxavierxd/Proyecto_IOT.git ~/Proyecto_IOT
cd ~/Proyecto_IOT/reto/rasp
./instalar.sh        # la primera vez crea .env y se detiene
nano .env            # poner contraseñas propias (y GOPRO_PASSWORD)
./instalar.sh
```

Qué hace `instalar.sh`, en orden:

1. Crea `.env` si no existe (y se detiene).
2. Agrega al usuario al grupo `dialout` (para abrir el puerto de la S3 sin sudo; hace falta cerrar sesión una vez).
3. Crea el venv del receptor e instala `pyserial`, `influxdb-client` y `PyMySQL`.
4. Instala ffmpeg, crea el venv del video (Pillow, numpy, OpenCV, ai-edge-litert) y configura la Wi-Fi de la GoPro.
5. `docker compose up -d --build`.
6. Instala y prende los servicios `ductobot-receptor` y `ductobot-video` y el timer `ductobot-respaldo.timer`.
7. Corre `publicar_tailscale.sh`.

Queda todo corriendo solo al prender la Pi.

**Ver que funcionó:** `docker compose ps` muestra los 5 contenedores `Up`; `systemctl status ductobot-receptor ductobot-video` en `active (running)`; el log del receptor dice `S3 conectada en /dev/ttyACM0`.

### Variables de `.env`

| Variable | Uso |
|---|---|
| `INFLUX_TOKEN`, `INFLUX_PASSWORD`, `INFLUX_ORG`, `INFLUX_BUCKET`, `INFLUX_URL` | InfluxDB (se fijan en el primer arranque del contenedor) |
| `MYSQL_ROOT_PASSWORD`, `MYSQL_USER`, `MYSQL_PASSWORD`, `MYSQL_HOST`, `MYSQL_PORT` | MySQL |
| `GF_PASSWORD` | usuario `admin` de Grafana |
| `INFLUX_READ_TOKEN` | token de solo lectura para la web (vacío = usa `INFLUX_TOKEN`) |
| `INFLUX_PUBLIC_TOKEN` | token de solo lectura para la versión pública (ductobot.dev); vacío = la versión pública no muestra datos |
| `GRAFANA_URL` | destino de «Abrir en Grafana» (lo llena `publicar_tailscale.sh`) |
| `GOPRO_SSID`, `GOPRO_PASSWORD`, `GOPRO_IFACE` | Wi-Fi de la GoPro y adaptador (vacío = el primero que no sea `wlan0`) |
| `USAR_INFLUX`, `USAR_MYSQL` | 1/0 para usar o no cada base |
| `PUERTO`, `BAUDIOS` | puerto de la S3 (vacío = buscar el CH343) y velocidad (2000000: 2 Mbaud, por el video a la tablet) |

`.env` **nunca** se sube al repo. Las contraseñas no van en ningún README.

## Flashear la S3 desde la Pi

```bash
cd ~/Proyecto_IOT && git pull
reto/rasp/flashear.sh                     # flashea ../esp32-s3
reto/rasp/flashear.sh ruta/otro/proyecto  # otro proyecto de PlatformIO
PUERTO=/dev/ttyACM0 reto/rasp/flashear.sh # puerto a mano
```

Detiene el receptor, compila y sube por el CH343, y lo vuelve a prender al terminar (aunque falle). La primera vez instala PlatformIO en `reto/pio-venv/` (ignorado por git) y descarga el compilador.

## Publicar en Tailscale

```bash
./publicar_tailscale.sh
```

- `https://pi5-iot.taila98768.ts.net` → web (`:8088`)
- `https://pi5-iot.taila98768.ts.net:8443` → Grafana (`:3001`)

Solo la tailnet, no es público (eso sería Funnel). La configuración sobrevive a reinicios. Requisito, una vez: el dueño de la tailnet habilita **Serve / HTTPS Certificates** en la consola de Tailscale. Ver lo publicado: `sudo tailscale serve status`.

## Publicar en internet: ductobot.dev

La versión pública sale por un **Cloudflare Tunnel**: el servicio `cloudflared` de la Pi abre una conexión de salida a Cloudflare, así que no hay que abrir puertos en el router ni tener IP pública.

| Qué | Valor |
|---|---|
| Servicio | `cloudflared` (systemd), con el token del túnel en `/etc/cloudflared/token` (fuera del repo) |
| Protocolo | `--protocol http2`: la red de la escuela bloquea QUIC (UDP 7844) |
| Ruta del túnel | `ductobot.dev` → `http://localhost:8088`, configurada en el panel Zero Trust de Cloudflare (pestaña Routes) |
| Acceso | sin login (sin Cloudflare Access): la versión pública es de solo lectura |

El mismo Caddy de `web/` sirve las dos versiones en el puerto 8088 y las distingue por los headers `Cf-Ray` / `Cf-Connecting-Ip` que agrega Cloudflare (desde internet no se pueden quitar). La pública usa `INFLUX_PUBLIC_TOKEN`, rechaza consultas Flux con `import` o `host:`, no deja pedir fotos ni `snapshot.jpg` y le dice a la página `readOnly: true` (oculta Grafana, Foto y Marcar fuga). Detalle en [`web/README.md`](web/README.md#versión-pública-ductobotdev).

**Ver que funcionó:** `check.sh` muestra `cloudflared (ductobot.dev)` en verde y https://ductobot.dev/config.json dice `"readOnly":true`.

## GoPro

Resumen (detalle en [`video/README.md`](video/README.md)):

1. La cámara (HERO4 Silver, firmware HD4.02.05) tiene su Wi-Fi renombrada a `ductobot-gopro`; la clave está en `.env` (`GOPRO_PASSWORD`).
2. En la cámara: **Wireless → GoPro App** (no "Pair" ni "RC").
3. El adaptador necesita su driver: `bash video/instalar_tx1u.sh` (lo hace `instalar.sh` si lo detecta). `bash video/conectar_gopro.sh` crea la conexión `gopro` en el adaptador USB (lo hace `instalar.sh`). Se conecta sola cuando la cámara prende su Wi-Fi.
4. `nmcli con show --active` debe mostrar `gopro` en `wlxc03a55a128bb`, y `curl http://10.5.5.9/gp/gpControl/status` contestar (la HERO4 no responde `ping`).

## Acceso de la Pi al repo

La Pi baja el código con una **deploy key** de solo lectura (`~/.ssh/id_ed25519_repo`), agregada en GitHub → Settings → Deploy keys del repo. En `~/.ssh/config` de la Pi:

```
Host github.com
    IdentityFile ~/.ssh/id_ed25519_repo
```

## Probar sin la S3

```bash
sudo systemctl stop ductobot-receptor
cd ~/Proyecto_IOT/reto/rasp/receptor
venv/bin/python receptor.py --simular      # inventa la misma telemetría que la S3
sudo systemctl start ductobot-receptor     # al terminar (Ctrl+C)
```

Opciones: `--puerto /dev/ttyACM0`, `--corrida nombre`, `--sin-influx`, `--sin-mysql`.

## Problemas comunes

| Síntoma | Revisar |
|---|---|
| Log: `esperando a la S3: no encuentro el CH343` | Cable al puerto **CH343** de la S3 (no al nativo); `ls /dev/ttyACM*`; `lsusb` debe mostrar `1a86` |
| Log: permiso denegado en `/dev/ttyACM0` | El usuario no está en `dialout`: correr `instalar.sh` y cerrar sesión |
| La S3 se reinicia al arrancar el receptor | Otro programa abrió el puerto con DTR/RTS (monitor serial); cerrarlo |
| `flashear.sh` dice que el puerto está ocupado | Un monitor serial abierto; el receptor ya lo detiene el script |
| Log: `influx: no responde` / `mysql: no responde` | `docker compose ps`; `docker compose logs influxdb` (o `mysql`). Lo pendiente se escribe solo al volver (hasta 1000 puntos) |
| La web dice **Sin conexión** | Contenedores `ductobot-web` y `ductobot-influx` arriba; `docker compose logs web` |
| La web abre pero no hay datos nuevos | `journalctl -u ductobot-receptor -f`: ¿llegan mensajes de la S3? |
| GoPro no transmite / se apaga su Wi-Fi a los 3 min | Ver [`video/README.md`](video/README.md#problemas-comunes) (red con nombre propio, Wireless → GoPro App, modo video) |
| Sin internet al conectar la GoPro | La conexión `gopro` debe tener `ipv4.never-default yes` (la crea así `conectar_gopro.sh`) |
| `ssh iot@pi5-iot` por Tailscale pide abrir un enlace en el navegador | Tailscale SSH en modo **check**: abrir el enlace e iniciar sesión con la cuenta de la tailnet. O entrar por la IP de la red local, o `ssh iot@100.99.190.38` |
| No abre `https://pi5-iot...` | Tailscale prendido en tu máquina; `sudo tailscale serve status` en la Pi; Serve habilitado en la consola |
| ductobot.dev da error 530 / 1033 | El túnel no está registrado (pasa tras reiniciar la Pi): `sudo systemctl restart cloudflared`; `journalctl -u cloudflared -f` |
| ductobot.dev abre pero sin datos | Falta `INFLUX_PUBLIC_TOKEN` en `.env`; después `docker compose up -d web` |
| Grafana sin datos de MySQL | Las horas en MySQL son UTC: revisar el rango de tiempo del dashboard |
| Tablas de MySQL no existen | `mysql/init/` solo corre con el volumen vacío. Para recrear: `docker compose down`, borrar el volumen `ductobot_mysql-data`, `docker compose up -d` (borra los datos) |
| Pi lenta, Wi-Fi inestable, se cae | Bajo voltaje: `vcgencmd get_throttled` debe dar `0x0`. Fuente de 5 V con 3 a 5 A; batería arriba de ~10.5 V |
| Pi caliente (más de 75 °C en la tablet) | Ventilador / disipador; el Coral también calienta |

## Mini glosario

- **systemd / servicio:** programa que Linux arranca solo al prender y reinicia si se cae (`systemctl status|restart|stop <servicio>`).
- **journalctl:** el log de los servicios (`journalctl -u ductobot-receptor -f` lo sigue en vivo).
- **Docker / contenedor:** cada servicio corre en su "caja" ya configurada; `docker compose` los levanta juntos según `docker-compose.yml`.
- **Volumen de Docker:** carpeta donde un contenedor guarda sus datos; sobrevive a reinicios y a `docker compose down`.
- **Measurement / tag / campo (InfluxDB):** el measurement es como una tabla; los tags son etiquetas para filtrar (`corrida`, `origen`); los campos son los valores medidos.
- **Bucket:** donde InfluxDB guarda los datos (`ductobot`).
- **Vista (MySQL):** una consulta guardada que se usa como si fuera una tabla.
- **Caddy:** servidor web de la imagen `web`; sirve la página y reenvía solo las consultas permitidas.
- **Tailscale serve:** publica un puerto local con HTTPS solo para la tailnet.
- **Deploy key:** llave SSH que solo puede leer un repo de GitHub.
- **DTR / RTS:** señales del puerto serie que el CH343 usa para reiniciar la S3; el receptor las deja apagadas.
- **never-default:** opción de NetworkManager para que una red (la de la GoPro) no se use para salir a internet.
