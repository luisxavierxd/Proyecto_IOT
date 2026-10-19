# web/ — dashboard web de Ductobot

**Propósito:** vista en vivo de la inspección junto a Grafana. Lee InfluxDB igual que Grafana, a través de un proxy (Caddy) que agrega el token del lado del servidor: la página nunca lo ve. Se levanta solo con `docker compose up -d` de `reto/rasp/` y queda en `http://<pi>:8088`.

**Estado:** funcional. Paneles, tableros editables, imagen Docker y tests listos. Copiado y adaptado del `web/` de TelemetryStack (datos) y del dashboard de ELYOS_ADC (tema y tableros).

| | |
|---|---|
| Entradas | InfluxDB 2.7 del stack (`bucket ductobot`) vía `POST /api/v2/query`; servicio de video de la Pi (GoPro, `:8090`) vía `/video/` |
| Salidas | sitio estático (`dist/`) servido por Caddy en la imagen Docker |
| Depende de | el esquema que escribe `../receptor/receptor.py` (`telemetria`, `estado_pi`, `eventos`, `fugas`, tags `corrida` y `equipo`) y el servicio de `../video/` |

## En palabras simples

Es una página que muestra al robot mientras inspecciona la tubería. Lo principal son las **fugas**: el video en vivo de la GoPro, un diagrama de la tubería con cada fuga en su metro y la lista de fugas con su foto. Además: hacia dónde va (brújula), cuánto ha avanzado, a qué velocidad, qué tan sucia está el agua (TDS en verde/ámbar/rojo) y, lo más importante, el **perfil de TDS a lo largo de la tubería**: en qué metro el agua salió mal. También muestra cómo está la Raspberry Pi (GoPro, Coral, internet, Tailscale, temperatura) y el enlace con la boya. Solo **lee** datos: no puede escribir ni borrar nada en InfluxDB.

```mermaid
flowchart LR
    rx["receptor.py"] --> influx[("InfluxDB :8087")]
    influx -- "solo POST /api/v2/query<br/>token del servidor" --> caddy["imagen web<br/>(Caddy) :8088"]
    caddy --> nav["navegador"]
    video["servicio de video<br/>(GoPro) :8090"] -- "GET /video/*<br/>POST /video/captura" --> caddy
    influx --> grafana["Grafana :3001"]
    nav -. "Abrir en Grafana" .-> grafana
```

Cómo está armado por dentro:

```mermaid
flowchart LR
    influx["influx.ts<br/>POST ./api/v2/query<br/>parser de CSV anotado"] --> feed
    queries["queries.ts<br/>Flux por measurement y corrida,<br/>lista de corridas, link a Grafana"] --> feed["feed.ts<br/>polling cada 1 s,<br/>backoff si falla"]
    feed --> session["session.ts<br/>series por measurement"]
    session --> ui["App.tsx + DashboardView.tsx<br/>cabecera, corrida, línea de tiempo, tableros"]
    ui --> panels["panels.tsx + ProfileChart.tsx + Chart.tsx"]
    ui --> leakp["leakPanels.tsx<br/>Video, Tubería, Fugas"]
    readings["readings.ts<br/>umbrales, perfil de TDS, alertas"] --> panels
    leaks["leaks.ts<br/>fugas, escala de la tubería,<br/>franja de TDS, marcadores"] --> leakp
    videots["video.ts<br/>./video/estado, captura"] --> leakp
```

Mini glosario:

- **Corrida:** cada arranque del receptor (tag `corrida`, p. ej. `20261018-175603`). El selector las lista de la más reciente a la más vieja; **Última** sigue en vivo a la más nueva.
- **En vivo / Revisión:** en vivo la página pide lo nuevo cada segundo; en revisión (una corrida vieja) carga la corrida completa y se recorre con la línea de tiempo.
- **Proxy:** Caddy recibe las consultas de la página, les pone el token y las pasa a InfluxDB. Solo deja pasar `POST /api/v2/query`; todo lo demás de `/api/` responde 403.
- **CSV anotado:** el formato en que InfluxDB responde las consultas.
- **Fuga:** un punto del measurement `fugas` (tag `origen` = `camara` | `tds` | `manual`; campos `distancia_m`, `confianza`, `tds_ppm` y `foto`, el archivo en `/video/fotos/`). La página solo las lee; «Marcar fuga» le pide la foto al servicio de video y el receptor la registra.

## Paneles

| Panel | Muestra |
|---|---|
| Video en vivo (`video`) | Stream MJPEG de la GoPro (`./video/stream.mjpg`) con datos encima: EN VIVO / SIN SEÑAL, fps, detector, detecciones, distancia y rumbo. Botones **Foto** (baja `snapshot.jpg`) y **Marcar fuga** (`POST ./video/captura`). Sin señal muestra «Cámara sin señal» y reintenta solo |
| Tubería (`pipe`) | Diagrama de 0 a lo recorrido (mínimo 10 m) con marcas por metro, franja de TDS por metro (máximo; verde/ámbar/rojo), el robot y un marcador por fuga (círculo = cámara, gota = TDS, rombo = manual). Pasar el mouse = detalle; clic en una fuga = seleccionarla; clic en la tubería = saltar al instante en que el robot pasó por ahí |
| Fugas (`leaks`) | Tarjetas de la más reciente a la más vieja: «a 7.4 m», hora, origen, confianza, TDS y miniatura (clic = foto en grande). Elegir una la resalta en Tubería y en el Perfil de TDS |
| Brújula | Rumbo en una brújula SVG y texto tipo «245° SO» |
| Distancia / Velocidad (`stat`) | Un campo grande con su unidad (se puede cambiar el campo) |
| TDS | Valor coloreado: verde < 600, ámbar 600–900, rojo > 900 ppm |
| Perfil de TDS | X = distancia (m), Y = TDS (ppm) de la corrida elegida, con líneas en 600 y 900 y una línea vertical por fuga; clic para saltar a ese instante |
| Gráfica | Series elegibles contra el tiempo (TDS, rumbo, RSSI, pérdidas, temperatura…) |
| Raspberry Pi | GoPro, Coral, Internet, Tailscale, temperatura del CPU, FPS de inferencia, detecciones |
| Enlace | Boya OK, RSSI, pérdidas y antigüedad del último dato (rojo si pasa de 3 s) |
| Alertas | Fuga nueva (últimos 60 s), TDS alto, alarma, boya sin señal, Pi caliente, datos atrasados |
| Eventos | Últimos botones presionados en la tablet |

La cabecera muestra cuántas fugas lleva la corrida («3 fugas»; parpadea si hay una nueva).

Hay dos tableros: **Inspección** (predeterminado: video y fugas arriba, la tubería debajo a todo lo ancho, luego brújula, números, TDS y perfil) y **Diagnóstico** (RSSI, pérdidas y temperatura del CPU). Con **Editar** se arrastran, redimensionan, agregan y quitan paneles; **Exportar**/**Importar** guardan el tablero en un JSON y se recuerda en el navegador (clave `ductobot-dashboards-v2`; al cambiar el predeterminado se sube la versión para que todos lo vean). Temas **Pits** (oscuro) y **Día** (claro).

Parámetros de URL: `?corrida=<id>`, `?tablero=inspeccion|diagnostico` y `?tema=pits|dia`.

## Desarrollo

```bash
cd reto/rasp/web
npm ci
npm run dev        # http://localhost:5173
npm test           # vitest
npm run lint       # oxlint
npm run build      # dist/
```

`npm run dev` hace lo mismo que Caddy: reenvía `POST /api/v2/query` a `INFLUX_URL` (o `http://localhost:8087`) con `INFLUX_READ_TOKEN` o `INFLUX_TOKEN`, y sirve `/config.json`, leyendo `reto/rasp/.env` (otra carpeta con `ENV_DIR`). Igual que Caddy, reenvía `/video/*` a `VIDEO_URL` (o `http://localhost:8090`): GET para todo y POST solo a `/video/captura`. Desde la laptop, contra la Pi: `INFLUX_URL=http://<pi>:8087` y `VIDEO_URL=http://<pi>:8090` en ese `.env`. Sin InfluxDB ni video alcanzables la página abre igual y muestra «Sin conexión», «sin datos» y «Cámara sin señal».

## Docker

Lo construye `docker-compose.yml` (servicio `web`). Para reconstruir después de cambios:

```bash
cd reto/rasp
docker compose up -d --build web
```

| Variable | Uso |
|---|---|
| `INFLUX_URL` | InfluxDB al que se reenvían las consultas (`http://influxdb:8086`) |
| `INFLUX_READ_TOKEN` | Token que inyecta el proxy. En `.env`, vacío = usa `INFLUX_TOKEN`; mejor uno de solo lectura |
| `INFLUX_ORG` | Org de InfluxDB |
| `INFLUX_BUCKET` | `ductobot` |
| `GRAFANA_URL` | Opcional; vacío = «Abrir en Grafana» va a `http://<misma máquina>:3001` |
| `VIDEO_URL` | Servicio de video que Caddy publica en `/video/` (`http://host.docker.internal:8090`: el host de la Pi, gracias a `extra_hosts: host-gateway`) |

Las imágenes `node:24-alpine` y `caddy:2.10.2-alpine` tienen variante arm64, así que se construye directo en la Pi 5.

**Token de solo lectura:** en InfluxDB (`http://<pi>:8087`) → *Load Data → API Tokens → Generate API Token → Custom API Token*, solo **Read** sobre `ductobot`, y ponerlo en `INFLUX_READ_TOKEN`.

**Seguridad:** el proxy no autentica a quien abre la página; cualquiera en la red de la Pi (o en el Tailscale) puede ver los datos y el video, pero no cambiar nada en InfluxDB. Lo único que escribe es `POST /video/captura` (una foto); cualquier otro método o ruta de `/video/` responde 403.
