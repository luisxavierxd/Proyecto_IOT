# Ductobot — reto final

**Propósito:** inspección de tuberías con una **boya** que flota dentro del tubo. Mientras avanza mide **rumbo**, **distancia recorrida** y **TDS** (qué tan sucia está el agua), su GoPro manda video a la Raspberry Pi, y todo se ve en una **tablet táctil** que el operador tiene en la superficie y en un **dashboard web** desde cualquier laptop o celular del equipo. Cada **fuga** queda registrada con el metro de tubería donde se encontró.

**Demo del dashboard:** https://luisxavierxd.github.io/Proyecto_IOT/, la misma página web con datos simulados en el navegador; funciona aunque la Pi esté apagada.

**Entrega de la materia (TC1004B):** [`entrega/`](entrega/README.md): fotos, presentaciones y video de la demo de Expo Ingenierías.

**Plan y tareas:** [`ROADMAP.md`](ROADMAP.md) (gates, Gantt e issues hacia Expo Ingenierías, 2 de diciembre de 2026) · [Project](https://github.com/users/luisxavierxd/projects/5) · [Manual del operador](docs/MANUAL_OPERADOR.md) · [Pruebas de banco](docs/pruebas/README.md)

**Estado (versión final, presentada en Expo Ingenierías el 2 de diciembre de 2026):** el sistema completo funciona de punta a punta. El ESP32 de la boya (`esp32/`) manda a la tablet por ESP-NOW las lecturas **reales** de la IMU (MPU6050), la brújula (QMC5883L) y la sonda TDS; si un sensor falta, ese valor se simula y el paquete lo marca. La tablet (ESP32-S3) muestra los datos y el video de la GoPro, y la Raspberry Pi guarda todo en InfluxDB y MySQL, registra las fugas con su metro y foto, y publica Grafana y el dashboard web: para el equipo por Tailscale y, en solo lectura, para cualquiera en **https://ductobot.dev**. Las fugas por cámara tienen dos detectores: para la demo, un **filtro de visión (OpenCV)** que encuentra los hoyos del banco sin entrenamiento (`DETECTOR=filtro`, el que se usó en la Expo), y para tubos reales, un **YOLOv8** entrenado con un dataset público de drenajes que corre en el Coral (`DETECTOR=modelo`).

| | |
|---|---|
| Entradas | sensores de la boya (IMU, brújula y TDS); video de la GoPro HERO4 por Wi-Fi; toques en la pantalla de la tablet y en la web |
| Salidas | pantalla de la tablet; LED de enlace de la boya; InfluxDB y MySQL en la Pi; Grafana y dashboard web por HTTPS en la tailnet; dashboard público de solo lectura en ductobot.dev; fotos de cada fuga; reporte PDF/CSV por corrida |
| Depende de | Raspberry Pi 5 con Docker, Tailscale y Cloudflare Tunnel; ESP32-S3 N16R8 + módulo SSD1963 de 5"; ESP32 DevKit en la boya; batería LiPo 3S con buck de 5 V; GoPro HERO4 Silver; Coral USB |

## En palabras simples

Ductobot tiene tres partes que se pasan los datos en cadena (solo hay **dos ESP32**: el de la boya y el de la tablet):

1. **La boya** es el vehículo: flota dentro del tubo con sus sensores y la **GoPro HERO4** al frente. Lleva una brújula (magnetómetro) y un acelerómetro para saber hacia dónde va, qué tan rápido y cuánto ha avanzado, y un sensor de **TDS** que mide los sólidos disueltos en el agua (si sube mucho, probablemente hay una fuga o entra tierra). Su ESP32 lee los sensores y los manda por radio (ESP-NOW) directo a la tablet; la GoPro manda su video por su propia Wi-Fi a la Pi. Va con batería (sin medidor de carga).
2. **La tablet** es una ESP32-S3 con una pantalla táctil de 5" que el operador tiene en la superficie, junto con la Pi. Muestra los datos de la boya y el estado de la Pi, y tiene botones (por ejemplo **Marcar fuga**). Se conecta a la Pi con un cable USB y le pasa todo lo que recibe.
3. **La Raspberry Pi 5** es el "servidor": guarda los datos en dos bases (InfluxDB y MySQL), recibe el video de la GoPro, lo pasa por el detector de fugas y publica dos páginas: **Grafana** y un **dashboard web propio**. Por **Tailscale** (una red privada tipo VPN) cualquier compañero las abre desde su laptop o celular, esté donde esté; y por un **túnel de Cloudflare** el dashboard sale en internet en **https://ductobot.dev**, en una versión de solo lectura para jueces y visitantes.

Si al arrancar no contesta la IMU o la sonda TDS, el ESP32 de la boya se inventa ese valor (avanza a ~0.3 m/s y pasa por una zona de agua sucia entre 6 y 9 m de cada 15 m) y lo marca como simulado. Con los sensores conectados, todo es real.

## Sistema completo

```mermaid
flowchart LR
    subgraph boya["Boya Ductobot, dentro del tubo"]
        mag["Magnetómetro<br/>brújula"]
        acc["Acelerómetro"]
        tdss["Sensor TDS"]
        espboya["ESP32 de la boya<br/>reto/esp32/"]
        gopro["GoPro HERO4 Silver<br/>su propia Wi-Fi, 10.5.5.9"]
    end
    subgraph tablet["Tablet, en la superficie"]
        s3["ESP32-S3 N16R8<br/>reto/esp32-s3/"]
        lcd["Pantalla 5 pulgadas SSD1963<br/>touch XPT2046"]
    end
    subgraph pi["Raspberry Pi 5, pi5-iot, en la superficie"]
        rx["receptor.py<br/>servicio systemd"]
        vid["video.py<br/>servicio systemd, :8090"]
        coral["Coral USB<br/>Edge TPU"]
        subgraph docker["Docker"]
            influx[("InfluxDB :8087")]
            mysql[("MySQL :3306")]
            graf["Grafana :3001"]
            adm["Adminer :8081"]
            web["Web con Caddy :8088"]
        end
        tss["tailscale serve<br/>HTTPS :443 y :8443"]
        cfd["cloudflared<br/>túnel de Cloudflare"]
    end
    nav["Navegadores del equipo<br/>laptops y celulares en la tailnet"]
    pub["Jueces y visitantes<br/>https://ductobot.dev, solo lectura"]

    mag --> espboya
    acc --> espboya
    tdss --> espboya
    espboya -- "ESP-NOW, canal 1<br/>cada 500 ms" --> s3
    s3 -. "latido y reiniciar distancia" .-> espboya
    s3 -- "bus paralelo 16 bits" --> lcd
    lcd -- "touch por SPI" --> s3
    s3 -- "USB del CH343<br/>JSON por línea, 2 Mbaud" --> rx
    vid -- "cuadros JPEG para la tablet" --> rx
    rx -- "estado de la Pi cada 1 s" --> s3
    rx --> influx
    rx --> mysql
    gopro -- "adaptador Wi-Fi USB<br/>video por UDP 8554" --> vid
    vid --> coral
    vid -- "eventos de fuga y fotos" --> rx
    influx --> graf
    mysql --> graf
    mysql --> adm
    influx -- "solo consultas" --> web
    vid -- "/video/" --> web
    web --> tss
    graf --> tss
    tss -- "Tailscale" --> nav
    web --> cfd
    cfd -- "internet" --> pub
```

## Qué es real y qué es simulado en la versión final

| Parte | Versión final | Dónde |
|---|---|---|
| Rumbo, velocidad, distancia | Real: MPU6050 + QMC5883L, rumbo compensado por inclinación. La distancia integra la aceleración y deja de sumar con la boya quieta; tiene error acumulado y no quedó validada contra la cinta métrica (FW-2, PRU-3) | `esp32/src/sensores.cpp` |
| TDS | Real (sonda en GPIO34), sin compensación de temperatura: se asume 25 °C. Sin calibración contra un medidor comercial (PRU-1) | `esp32/src/sensores.cpp` |
| Enlace con la boya por ESP-NOW (RSSI, pérdidas, "boya sin señal") | Real | `esp32/`, `esp32-s3/src/enlace_boya.cpp` |
| ESP32 de la boya | Real (DevKit con CP210x) | `esp32/` |
| Medidor de batería | No hay | — |
| Pantalla, touch, botones de la tablet | Real | `esp32-s3/` |
| Enlace USB S3 ↔ Pi | Real | `esp32-s3/src/enlace_pi.cpp`, `rasp/receptor/` |
| Estado de la Pi (temperatura, internet, Tailscale, Coral, GoPro) | Real | `rasp/receptor/estado_pi.py` |
| InfluxDB, MySQL, Grafana, Adminer, web | Real | `rasp/docker-compose.yml` |
| Video de la GoPro en la web | Real (se reconecta sola si la cámara se reinicia) | `rasp/video/video.py` |
| Video en la pantalla de la tablet | Real: JPEG por el CH343 a 2 Mbaud | `esp32-s3/src/video.cpp`, `rasp/video/` |
| Detector de fugas por cámara (demo) | Real: filtro de OpenCV que busca hoyos redondos (oscuros sobre fondo claro, o claros sobre fondo oscuro con la luz apagada), sin entrenamiento. Es el que se usó en la Expo | `rasp/video/filtro_hoyos.py` |
| Detector de fugas por cámara (campo) | Real: YOLOv8 de 15 clases (dataset público de drenajes) en el Coral, ~15 fps. No reconoce los hoyos del banco (dominio distinto), por eso la demo usa el filtro (IA-4) | `rasp/modelos/`, `rasp/video/video.py` |
| Una fuga = un registro | Real: el video sigue cada fuga entre cuadros y mide cuánto se mueve la cámara para no volver a contarla | `rasp/video/video.py`, `rasp/video/movimiento.py` |
| Dashboard público | Real: https://ductobot.dev por un túnel de Cloudflare, solo lectura | `rasp/web/Caddyfile` |
| Reporte por corrida | Real: PDF imprimible y CSV desde la web | `rasp/web/src/report.ts` |
| Fugas por TDS y por botón Marcar fuga | Real | `rasp/receptor/receptor.py` |
| Botones Detección y Nueva corrida | Real: Detección prende/apaga el detector; Nueva corrida reinicia la distancia y abre una corrida nueva. Todos quedan en la tabla `eventos` | `esp32-s3/src/ui.cpp`, `rasp/receptor/receptor.py` |
| Luz de la cámara | Luz de buceo con su propio interruptor (no la controla el sistema) | — |
| LED de enlace de la boya | Real: GPIO2 prendido mientras la tablet la oye | `esp32/src/main.cpp` |

## Una muestra de telemetría, de punta a punta

Desde que el sensor mide hasta que la gráfica se mueve en el navegador pasa alrededor de 1 a 2 s.

```mermaid
sequenceDiagram
    participant SEN as ESP32 de la boya
    participant S3 as Tablet ESP32-S3
    participant RX as receptor.py en la Pi
    participant INF as InfluxDB
    participant MY as MySQL
    participant WEB as Web con Caddy
    participant NAV as Navegador
    SEN->>S3: PaqueteBoya por ESP-NOW cada 500 ms<br/>rumbo, distancia, velocidad, TDS, bits de simulado
    S3->>S3: guarda en estado y redibuja la pantalla
    S3->>RX: línea JSON t=tel cada 500 ms
    RX->>INF: punto telemetria, tags corrida y equipo
    RX->>MY: fila en la tabla telemetria
    RX->>S3: línea JSON t=pi cada 1 s, sirve de heartbeat
    loop cada 1 s
        NAV->>WEB: POST /api/v2/query, sin token
        WEB->>INF: misma consulta, Caddy agrega el token
        INF-->>WEB: CSV anotado
        WEB-->>NAV: datos nuevos y los paneles se redibujan
    end
```

## Cómo se registra una fuga

Hay tres orígenes. Todas terminan igual: el receptor guarda la fuga en las dos bases con la **distancia de la boya en ese momento**, el TDS y una foto de la GoPro, y le avisa a la tablet cuántas van.

| Origen | Cuándo |
|---|---|
| `camara` | el detector ve una fuga nueva (con el modelo, confianza de 0.5 o más). Un evento por fuga cuando aparece, nunca dos con menos de 3 s; el receptor junta las que caen a menos de 0.3 m de la anterior (8 cm con el filtro de la demo) |
| `tds` | el TDS pasa de **900 ppm**; la siguiente se cuenta hasta que baje de 850 y vuelva a subir |
| `manual` | botón **Marcar fuga** de la tablet o de la web |

```mermaid
sequenceDiagram
    participant VID as video.py
    participant S3 as Tablet S3
    participant NAV as Web
    participant RX as receptor.py
    participant DB as InfluxDB y MySQL
    alt origen camara
        VID->>VID: el detector ve una fuga, guarda foto<br/>y publica un evento en /estado
        RX->>VID: GET /estado, cada 1 s
        VID-->>RX: evento nuevo con foto y confianza
    else origen tds
        S3->>RX: t=tel con TDS arriba de 900
        RX->>VID: POST /captura, origen tds, interno
        VID-->>RX: nombre de la foto
    else origen manual desde la tablet
        S3->>RX: t=cmd, boton captura
        RX->>VID: POST /captura, origen manual, interno
        VID-->>RX: nombre de la foto
    else origen manual desde la web
        NAV->>VID: POST /video/captura, pasando por Caddy
        VID->>VID: guarda foto y publica un evento manual
        RX->>VID: GET /estado, cada 1 s
        VID-->>RX: evento nuevo
    end
    RX->>DB: fuga con distancia_m, origen, confianza, tds_ppm y foto
    RX->>S3: t=pi con fugas y fuga_m
    Note over S3: muestra "N FUGAS, última a X m"
```

## Carpetas

| Carpeta | Dispositivo | Qué hace | Estado |
|---|---|---|---|
| [`esp32-s3/`](esp32-s3/README.md) | ESP32-S3 N16R8 + pantalla SSD1963 800×480 con touch | Dashboard táctil; recibe a la boya por ESP-NOW y la reenvía a la Pi | Funciona |
| [`esp32-s3/referencia_espidf/`](esp32-s3/referencia_espidf/README.md) | la misma S3 | Primera versión en ESP-IDF y los hallazgos del hardware | Solo referencia |
| [`rasp/`](rasp/README.md) | Raspberry Pi 5 (Ubuntu 24.04) | Receptor, InfluxDB, MySQL, Grafana, web, video, flasheo de la S3 | Instalado en `pi5-iot` |
| [`rasp/web/`](rasp/web/README.md) | (corre en la Pi, en Docker) | Dashboard web propio | Funciona |
| [`rasp/video/`](rasp/video/README.md) | (corre en la Pi) | Video de la GoPro, detectores de fugas (filtro y modelo), fotos | Funciona |
| [`rasp/modelos/`](rasp/modelos/README.md) | — | Modelo YOLOv8 del detector para el Coral | Entrenado; se activa copiándolo |
| [`esp32/`](esp32/README.md) | ESP32 de la boya | Leer sensores y mandarlos por ESP-NOW a la tablet | Funciona, sensores reales |
| [`docs/`](docs/MANUAL_OPERADOR.md) | — | Manual del operador y hojas de las pruebas de banco | — |
| [`entrega/`](entrega/README.md) | — | Fotos, presentaciones y video para la entrega de la materia | — |

## Arranque rápido

**1. Pi (una vez).** Clonar el repo y correr el instalador. Detalle en [`rasp/README.md`](rasp/README.md#instalar).

```bash
git clone git@github.com:luisxavierxd/Proyecto_IOT.git ~/Proyecto_IOT
cd ~/Proyecto_IOT/reto/rasp
./instalar.sh        # la primera vez crea .env y se detiene: poner contraseñas propias
./instalar.sh        # ahora sí instala todo
```

**2. Tablet.** Conectar la S3 a la Pi por el USB del **CH343** (nunca el USB nativo) y flashear desde la Pi:

```bash
~/Proyecto_IOT/reto/rasp/flashear.sh
```

La primera vez que arranca pide **calibrar el touch** (tocar la punta de 4 flechas con la uña o un stylus).

**3. Ver los datos** desde cualquier máquina con Tailscale en la tailnet: abrir **https://pi5-iot.taila98768.ts.net**.

**Ver que funcionó:** en la tablet los LEDs **PI** y **BOYA** del encabezado están en verde y no aparece la franja roja; en la web la cabecera dice que está en vivo y los números se mueven; `journalctl -u ductobot-receptor -f` en la Pi muestra `S3 conectada en /dev/ttyACM0`.

## Direcciones

En internet, sin login y en **solo lectura** (túnel de Cloudflare en la Pi; sin Grafana, sin fotos a pedido ni Marcar fuga). Solo funciona mientras la Pi está prendida:

| Qué | Dirección |
|---|---|
| **Dashboard público** | **https://ductobot.dev** |

Por HTTPS, para toda la tailnet, versión completa (lo publica `rasp/publicar_tailscale.sh`):

| Qué | Dirección |
|---|---|
| **Dashboard web** | **https://pi5-iot.taila98768.ts.net** |
| Grafana | https://pi5-iot.taila98768.ts.net:8443 |

Directo a cada puerto, desde la red local o por la IP de Tailscale de la Pi (`100.99.190.38`). Las contraseñas están en el `.env` de la Pi, **nunca en el repo**:

| Qué | Puerto | Usuario |
|---|---|---|
| Dashboard web | `http://<pi>:8088` | sin usuario (solo lectura) |
| Grafana | `http://<pi>:3001` | `admin` / `GF_PASSWORD` |
| InfluxDB | `http://<pi>:8087` | `admin` / `INFLUX_PASSWORD` |
| Adminer (MySQL en el navegador) | `http://<pi>:8081` | `MYSQL_USER` / `MYSQL_PASSWORD`, servidor `mysql` |
| MySQL directo | `<pi>:3306`, base `ductobot` | igual que Adminer |
| Video de la GoPro | `http://<pi>:8090/stream.mjpg` | sin usuario |

## Actualizar

Después de un cambio en el repo, en la Pi (por SSH):

```bash
cd ~/Proyecto_IOT && git pull
sudo systemctl restart ductobot-receptor              # si cambió rasp/receptor/
sudo systemctl restart ductobot-video                 # si cambió rasp/video/
reto/rasp/flashear.sh                                 # si cambió esp32-s3/
(cd reto/rasp && docker compose up -d --build web)    # si cambió rasp/web/
(cd reto/rasp && docker compose up -d)                # si cambió docker-compose.yml o Grafana
```

## Desarrollo desde una laptop

- **Firmware de la S3:** PlatformIO con Arduino. `cd esp32-s3` y `pio run -t upload --upload-port COMxx`, **siempre por el CH343**. Ver [`esp32-s3/README.md`](esp32-s3/README.md#compilar-y-subir).
- **No conectar el USB nativo de la S3 a la laptop:** tumbó Windows dos veces (pantallazo azul `0xEF`).
- **Receptor sin hardware:** `python rasp/receptor/receptor.py --simular` inventa telemetría (necesita InfluxDB y MySQL alcanzables, o `--sin-influx` / `--sin-mysql`).
- **Web contra la Pi:** ver [`rasp/web/README.md`](rasp/web/README.md#desarrollo).

## Energía y alimentación

```mermaid
flowchart LR
    lipo["LiPo 3S<br/>12.6 V llena<br/>mantener arriba de 10.5 V"] --> buck["Buck 5 V 3 A"]
    buck --> riel["Riel de 5 V<br/>de la protoboard"]
    riel --> caps["1000 µF + 2.2 µF<br/>pegados al conector"]
    caps --> mod["Módulo de pantalla<br/>pines 5V y LED_A"]
    riel --> s3["ESP32-S3<br/>pin 5V"]
    s3 -- "3V3 de la S3" --> mod33["Módulo de pantalla<br/>pin 3.3V, lógica"]
    lipo -. "recomendado:<br/>buck propio 5 V 5 A" .-> pi["Raspberry Pi 5<br/>+ Coral + adaptador Wi-Fi"]
    gnd["GND común:<br/>S3, módulo, buck y Pi"]
```

En las pruebas, la Pi también se alimentó de la misma LiPo. Un solo buck de 5 V 3 A no alcanza para la Pi 5, el Coral, la pantalla y la S3 juntos: la Pi debe ir en **su propio buck de 5 V 5 A** (o una fuente USB-C de 5 V 5 A en banco), con el **GND común** al resto.

**Lección de la batería:** con la LiPo 3S a **~9.6 V** (casi vacía) todo falló al mismo tiempo: rayas en la pantalla, la Wi-Fi se caía y la Pi dejó de contestar. Parecía un problema de software y era la batería.

- Medir la LiPo antes de cada prueba y **cargarla si baja de ~10.5 V** (3.5 V por celda). Nunca dejarla bajar de 9 V: se daña.
- La **Pi 5 necesita 5 V firmes con 3 a 5 A**; el Coral y el adaptador Wi-Fi USB suben el consumo.
- En la Pi, `vcgencmd get_throttled` debe dar **`throttled=0x0`**. Cualquier otro valor = hubo bajo voltaje o calentamiento.
- Detalles del cableado de la pantalla (capacitores, 3.3 V, pull-up de GPIO0) en [`esp32-s3/README.md`](esp32-s3/README.md#alimentación).

## Problemas comunes

| Síntoma | Revisar |
|---|---|
| Rayas en la pantalla, Wi-Fi que se cae y la Pi no contesta, todo a la vez | Batería baja (menos de ~10.5 V) o fuente débil. `vcgencmd get_throttled` en la Pi |
| La tablet muestra **PI SIN ENLACE** | Cable USB al CH343 (no al nativo); `systemctl status ductobot-receptor`; que nadie más tenga el puerto abierto (monitor serial, `flashear.sh`) |
| La tablet muestra **BOYA SIN SEÑAL** | La boya está apagada, fuera de alcance o reiniciándose (abrir su monitor serial la reinicia). Revisar que las dos usen `CANAL_ESPNOW` y la misma `VERSION_PAQUETE` de `paquete_boya.h` |
| La web dice **Sin conexión** | Que el contenedor `ductobot-web` y `ductobot-influx` estén arriba: `docker compose ps` en `rasp/` |
| La web abre pero sin datos nuevos | El receptor no recibe nada: `journalctl -u ductobot-receptor -f` |
| No abre `https://pi5-iot...` | Tailscale prendido en tu laptop/celular y en la misma tailnet; `sudo tailscale serve status` en la Pi |
| ductobot.dev da error 530 / 1033 | La Pi está apagada o el túnel no se registró tras reiniciarla: `sudo systemctl restart cloudflared` en la Pi |
| ductobot.dev no abre en la red de la escuela | La red lo bloquea por nombre de dominio; abrirlo con datos móviles |
| "Cámara sin señal" en la web | Ver [`rasp/video/README.md`](rasp/video/README.md#problemas-comunes) |
| `ssh` por Tailscale pide abrir el navegador | Es el modo *check* de Tailscale SSH; ver [`rasp/README.md`](rasp/README.md#problemas-comunes) |
| Pantalla blanca, barras o líneas en la tablet | Ver [`esp32-s3/README.md`](esp32-s3/README.md#problemas-comunes) |

## Mini glosario

- **Telemetría:** los datos que manda la boya mientras recorre el tubo (rumbo, distancia, TDS…).
- **TDS (Total Dissolved Solids):** sólidos disueltos en el agua, en ppm. Verde < 600, ámbar 600–900, rojo > 900.
- **Corrida:** un recorrido del tubo. Empieza al arrancar el receptor de la Pi o con el botón **Nueva corrida** de la tablet; todos los datos llevan su nombre (fecha y hora, p. ej. `20261018-170000`).
- **Filtro de hoyos:** detector de fugas por visión clásica (OpenCV): busca manchas redondas que se repiten en varios cuadros. No necesita entrenamiento; se usó en la demo.
- **Cloudflare Tunnel:** conexión de salida de la Pi a Cloudflare que publica el dashboard en ductobot.dev sin abrir puertos en la red.
- **ESP-NOW:** radio directa entre ESP32, sin router de Wi-Fi.
- **Boya:** el vehículo que flota dentro del tubo; lleva los sensores, la GoPro y un ESP32 que manda los datos a la tablet por ESP-NOW.
- **CH343:** el chip USB-serial de la DevKit de la S3. Es el único puerto USB que se usa.
- **Heartbeat:** mensaje periódico que dice "sigo vivo"; si deja de llegar 2.5 s, la tablet marca PI SIN ENLACE.
- **Docker:** programa que corre cada servicio (InfluxDB, MySQL, Grafana, web) en su propia "caja" ya configurada; se levantan todos con `docker compose up -d`.
- **systemd:** el administrador de servicios de Linux; arranca el receptor y el video al prender la Pi y los reinicia si fallan.
- **InfluxDB:** base de datos de series de tiempo (un valor por instante); la usan Grafana y la web.
- **MySQL:** base de datos de tablas con SQL; la que pide el curso.
- **Grafana:** página para armar gráficas sobre las bases de datos.
- **Tailscale / tailnet:** red privada que une las máquinas del equipo como si estuvieran en la misma red; `tailscale serve` publica páginas con HTTPS solo dentro de ella.
- **Coral (Edge TPU):** acelerador USB para correr redes neuronales rápido en la Pi.
- **LVGL:** librería para hacer interfaces (botones, gráficas, pestañas) en microcontroladores.
