# web/ — dashboard web de Ductobot

**Propósito:** vista en vivo de la inspección junto a Grafana. Lee InfluxDB igual que Grafana, a través de un proxy (Caddy) que agrega el token del lado del servidor: la página nunca lo ve. Se levanta solo con `docker compose up -d` de `reto/rasp/` y queda en `http://<pi>:8088`.

El logo oficial en `public/ducto-bot-icon.png` se usa en la cabecera y como favicon.

**Estado (versión final):** funcional. Paneles, tableros editables, cajas de detección dibujadas encima del video, reporte por corrida (PDF y CSV), versión móvil, versión pública de solo lectura en ductobot.dev, modo demo sin la Pi (también publicado en GitHub Pages), imagen Docker y tests listos. Copiado y adaptado del `web/` de TelemetryStack (datos) y del dashboard de ELYOS_ADC (tema y tableros).

| | |
|---|---|
| Entradas | InfluxDB 2.7 del stack (`bucket ductobot`) vía `POST /api/v2/query`; servicio de video de la Pi (GoPro, `:8090`) vía `/video/` |
| Salidas | sitio estático (`dist/`) servido por Caddy en la imagen Docker |
| Depende de | el esquema que escribe `../receptor/receptor.py` (`telemetria`, `estado_pi`, `eventos`, `fugas`, tags `corrida` y `equipo`) y el servicio de `../video/` |

## En palabras simples

Es una página que muestra a la boya mientras inspecciona la tubería. Lo principal son las **fugas**: el video en vivo de la GoPro, un diagrama de la tubería con cada fuga en su metro y la lista de fugas con su foto. Además: hacia dónde va (brújula), cuánto ha avanzado, a qué velocidad, qué tan sucia está el agua (TDS en verde/ámbar/rojo) y, lo más importante, el **perfil de TDS a lo largo de la tubería**: en qué metro el agua salió mal. También muestra cómo está la Raspberry Pi (GoPro, Coral, internet, Tailscale, temperatura) y el enlace con la boya. Solo **lee** datos: no puede escribir ni borrar nada en InfluxDB.

```mermaid
flowchart LR
    rx["receptor.py<br/>servicio de la Pi"] --> influx[("InfluxDB :8087<br/>bucket ductobot")]
    subgraph imagen["Contenedor ductobot-web :8088"]
        caddy["Caddy"]
        dist["dist/<br/>página ya compilada"]
    end
    nav["Navegador"] -- "GET /" --> caddy
    caddy --> dist
    nav -- "POST /api/v2/query<br/>sin token" --> caddy
    caddy -- "misma consulta<br/>+ token del servidor" --> influx
    nav -- "GET /video/stream.mjpg, /video/estado<br/>POST /video/captura" --> caddy
    caddy -- "host.docker.internal:8090" --> video["video.py<br/>GoPro :8090"]
    nav -- "GET /config.json" --> caddy
    influx --> grafana["Grafana :3001"]
    nav -. "Abrir en Grafana" .-> grafana
    tss["tailscale serve<br/>https :443"] --> caddy
```

Qué deja pasar Caddy:

| Ruta | Método | Va a |
|---|---|---|
| `/api/v2/query` | POST | InfluxDB, con el token agregado por Caddy |
| `/api/*` (todo lo demás) | cualquiera | **403** |
| `/video/*` | GET, HEAD | servicio de video de la Pi |
| `/video/captura` | POST | servicio de video (guarda una foto y marca una fuga) |
| `/video/*` (otro método) | — | **403** |
| `/config.json` | GET | org, bucket y URL de Grafana (sin secretos) |
| todo lo demás | GET | la página (`/srv`, con `index.html` de respaldo) |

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

## En vivo y revisión

La página siempre carga la **corrida completa** (el perfil de TDS necesita todo el recorrido; una hora a 2 Hz son ~7 200 filas). Después:

| Modo | Cuándo | Qué hace |
|---|---|---|
| **En vivo** | la corrida tuvo datos hace menos de 2 min | pide lo nuevo cada **1 s** desde el último dato recibido (con 5 s de solape); si falla, reintenta con espera creciente hasta 15 s |
| **Sin datos hace N s** | en vivo, pero no llega nada nuevo por más de 3 s | sigue preguntando; el receptor o la S3 dejaron de mandar |
| **Sin conexión** | la consulta a InfluxDB falla | reintenta solo |
| **Revisión** | se eligió una corrida vieja | carga una vez; con más de ~20 000 puntos promedia (`aggregateWindow`) y la cabecera dice cada cuánto |

El selector de corrida lista las de los últimos 30 días; **Última** sigue en vivo a la más nueva. En vivo, mover la línea de tiempo deja de seguir el presente; **Volver a en vivo** regresa.

```mermaid
sequenceDiagram
    participant NAV as Navegador
    participant CAD as Caddy
    participant INF as InfluxDB
    NAV->>CAD: lista de corridas, últimos 30 días
    CAD->>INF: consulta Flux + token
    INF-->>NAV: corridas, la más nueva primero
    NAV->>CAD: corrida completa, measurements telemetria, estado_pi, eventos y fugas
    INF-->>NAV: CSV anotado
    alt último dato hace menos de 2 min
        loop cada 1 s
            NAV->>CAD: datos desde el último _time menos 5 s
            INF-->>NAV: filas nuevas
            NAV->>NAV: agrega a la sesión y redibuja
        end
    else corrida vieja
        NAV->>NAV: modo Revisión, sin más consultas
    end
```

## Paneles

| Panel | Muestra |
|---|---|
| Video en vivo (`video`) | Stream MJPEG de la GoPro (`./video/stream.mjpg`) con datos encima: EN VIVO / SIN SEÑAL, fps, detector, detecciones, distancia y rumbo. Botones **Foto** (baja `snapshot.jpg`) y **Marcar fuga** (`POST ./video/captura`). Sin señal muestra «Cámara sin señal» y reintenta solo |
| Tubería (`pipe`) | Diagrama de 0 a lo recorrido (mínimo 10 m) con marcas por metro, franja de TDS por metro (máximo; verde/ámbar/rojo), la boya y un marcador por fuga (círculo = cámara, gota = TDS, rombo = manual). Pasar el mouse = detalle; clic en una fuga = seleccionarla; clic en la tubería = saltar al instante en que la boya pasó por ahí |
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
npm run demo       # igual, con datos simulados (sin la Pi)
npm test           # vitest
npm run lint       # oxlint
npm run build      # dist/
```

`npm run dev` hace lo mismo que Caddy: reenvía `POST /api/v2/query` a `INFLUX_URL` (o `http://localhost:8087`) con `INFLUX_READ_TOKEN` o `INFLUX_TOKEN`, y sirve `/config.json`, leyendo `reto/rasp/.env` (otra carpeta con `ENV_DIR`). Igual que Caddy, reenvía `/video/*` a `VIDEO_URL` (o `http://localhost:8090`): GET para todo y POST solo a `/video/captura`. Sin InfluxDB ni video alcanzables la página abre igual y muestra «Sin conexión», «sin datos» y «Cámara sin señal».

**Modo demo, solo la laptop** (sin la Pi, sin InfluxDB, sin Docker): `npm run demo` abre la misma página en `http://localhost:5173` con datos inventados por `demo/simulador.ts`, un plugin de Vite que contesta las consultas Flux y el video en lugar del proxy. Sirve para probar la interfaz y los paneles sin hardware.

| Qué simula | Cómo |
|---|---|
| Corridas | una vieja de 4 min que terminó hace 1 h (abre en **Revisión**) y una **en vivo** que arranca con el servidor |
| Telemetría (2 Hz) | ~0.3 m/s, rumbo que oscila ±40° alrededor del este, TDS ~350 ppm que sube a ~1250 ppm entre 6 y 9 m de cada 15 m, RSSI y pérdidas con ruido, `simulado = 3` |
| Fugas | por TDS con las reglas de `receptor.py` (> 900, se rearma < 850); por «cámara» a 3.2 m y 11.5 m de cada 15 m; **Marcar fuga** agrega una manual |
| Raspberry Pi (1 Hz) | todo en verde, temperatura del CPU entre ~46 y ~58 °C |
| Video | un SVG animado (interior de un tubo) en lugar del MJPEG; detecciones cerca de las fugas de cámara; las fotos son un SVG con el nombre del archivo |
| Eventos | botón **Detección** de la tablet (ON/OFF) cada 45 s |

Reiniciar `npm run demo` (o editar `demo/simulador.ts`) empieza una corrida nueva. Para abrirlo desde un celular en la misma red: `npm run demo -- --host`.

**Demo en GitHub Pages:** https://luisxavierxd.github.io/Proyecto_IOT/. Es el mismo modo demo, pero como sitio estático: `npm run build:pages` compila en `dist-pages/` la página y `demo/sw.ts` como `sw.js`, un *service worker* que contesta dentro del navegador `config.json`, `api/v2/query` y `video/*` (también las imágenes del video y de las fotos) con `demo/simulador.ts`. La página espera a que el worker la controle antes de arrancar (`src/demoPages.ts`), y `config.json` dice `demo: true`: aparece la etiqueta **DEMO · datos simulados** y se oculta «Abrir en Grafana». La corrida en vivo empieza al inicio del bloque de 5 minutos. El workflow [`.github/workflows/pages.yml`](../../../.github/workflows/pages.yml) corre los tests y la publica en cada push a `main` que cambie `reto/rasp/web/`.

Probarla en la laptop: `npm run build:pages` y `npx vite preview --mode pages`.

**Túnel simulado.** En la demo, el panel «Video en vivo» es la cámara de la boya dentro de un tubo de 40 m con 8 hoyos, grietas, raíces y agua (`src/tunel/`). El **filtro de hoyos de la Expo, pasado a TypeScript** (`src/tunel/filtro.ts`, los mismos números que `rasp/video/filtro_hoyos.py`), corre en un web worker sobre cada cuadro; cada fuga que encuentra entra a la corrida en vivo con su metro y la foto del cuadro, y el TDS sube cerca de los hoyos (fugas por TDS). La boya avanza sola (botón Auto); con ▲ ▼ o la rueda del mouse se maneja, con ◀ ▶ se gira la vista (con el panel enfocado también sirven las flechas y W A S D). `?metro=N` en la dirección la arranca en ese metro. Diseño y decisiones: [`demo/DISENO_TUNEL.md`](demo/DISENO_TUNEL.md).

**Desde la laptop, contra la Pi** (con Tailscale prendido): en `reto/rasp/.env` de la laptop poner `INFLUX_URL=http://pi5-iot:8087`, `VIDEO_URL=http://pi5-iot:8090`, `INFLUX_ORG` y un token (de preferencia de solo lectura). El `.env` de la laptop tampoco se sube.

```mermaid
flowchart LR
    edit["Editar src/<br/>en la laptop"] --> dev["npm run dev<br/>localhost:5173"]
    dev -- "proxy de Vite<br/>igual que Caddy" --> pi["InfluxDB y video<br/>de la Pi"]
    dev --> ok{"¿Se ve bien?"}
    ok -- "no" --> edit
    ok -- "sí" --> test["npm test<br/>npm run lint"]
    test --> push["git push"]
    push --> pull["En la Pi: git pull"]
    pull --> build["docker compose up -d --build web"]
    build --> listo["https://pi5-iot.taila98768.ts.net"]
```

Para agregar un panel: el tipo va en `panels.tsx` (o `leakPanels.tsx`), y su lugar en los tableros predeterminados en `src/layouts/*.json`. Si se cambia un tablero predeterminado, subir la versión de la clave de guardado en `dashboard.ts` para que todos lo vean.

**Problemas comunes**

| Síntoma | Revisar |
|---|---|
| «Sin conexión» | Contenedores `ductobot-web` e InfluxDB arriba (`docker compose ps`); en dev, `INFLUX_URL` y el token del `.env` |
| Errores 401 en la consola | Token equivocado o sin permiso de lectura sobre `ductobot` |
| «Sin datos hace N s» | El receptor no está escribiendo: `journalctl -u ductobot-receptor -f` |
| «Cámara sin señal» | Servicio de video: ver [`../video/README.md`](../video/README.md#problemas-comunes) |
| No aparece un cambio después de `git pull` | Faltó `docker compose up -d --build web`; recargar sin caché (Ctrl+Shift+R) |
| Tablero viejo después de actualizar | Se guarda en el navegador: **Restablecer** o borrar la clave `ductobot-dashboards-v2` |
| «Abrir en Grafana» va a una dirección vieja | `GRAFANA_URL` en `.env` (lo pone `publicar_tailscale.sh`) y `docker compose up -d web` |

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

## Versión pública (ductobot.dev)

El mismo contenedor sirve una segunda versión, de **solo lectura**, para quien entra desde internet por https://ductobot.dev (túnel de Cloudflare en la Pi; ver [`../README.md`](../README.md#publicar-en-internet-ductobotdev)). Caddy la reconoce porque Cloudflare agrega los headers `Cf-Ray` / `Cf-Connecting-Ip` a cada petición, y quien entra por internet no los puede quitar.

| | Equipo (LAN y Tailscale) | Pública (ductobot.dev) |
|---|---|---|
| Token de InfluxDB | `INFLUX_READ_TOKEN` | `INFLUX_PUBLIC_TOKEN` (solo lectura del bucket) |
| Consultas Flux | cualquiera de lectura | se rechazan las que tienen `import` o `host:` (podrían hacer que la Pi pida otras direcciones) |
| Video | GET de todo y `POST /video/captura` | solo GET; sin `snapshot.jpg` ni `POST` |
| `config.json` | `readOnly: false` | `readOnly: true`: la página oculta «Abrir en Grafana», «Foto» y «Marcar fuga» |

Las dos tienen versión móvil (dos columnas, alturas de teléfono, video 4:3).
