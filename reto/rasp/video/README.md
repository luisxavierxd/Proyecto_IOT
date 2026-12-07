# video/ — video de la GoPro y detector de fugas

**Propósito:** recibir la vista previa en vivo de la GoPro HERO4, pasarla por el detector de fugas (Coral) y servirla como video para el navegador. Guarda una foto de cada fuga y avisa al receptor para que la registre con la distancia de la boya.

**Estado (versión final):** el video funciona en la web y en la pantalla de la tablet. Hay dos detectores de fugas: el **filtro de hoyos** (`DETECTOR=filtro`, OpenCV, el de la demo de la Expo) y el **YOLOv8 en el Coral** (`DETECTOR=modelo`, para tubos reales; ver [`../modelos/README.md`](../modelos/README.md)). Sin detector, el video sigue igual y las fugas se registran por TDS o a mano.

| | |
|---|---|
| Entradas | vista previa de la GoPro (MPEG-TS H.264 432×240 por UDP 8554); `POST /captura` del receptor y del botón Marcar fuga de la web; modelo `../modelos/fugas_edgetpu.tflite` (opcional) |
| Salidas | HTTP en `:8090`: video MJPEG, último cuadro, estado JSON, fotos; fotos en `fotos/` |
| Depende de | adaptador TP-Link Archer TX1U Nano con su driver (`instalar_tx1u.sh`); conexión Wi-Fi `gopro` (`conectar_gopro.sh`); ffmpeg; Pillow, numpy y OpenCV; `ai-edge-litert` y `libedgetpu` para el Coral |

Corre como el servicio de systemd `ductobot-video` (`video/venv/bin/python video.py`). Log: `journalctl -u ductobot-video -f`.

## En palabras simples

La GoPro va al frente de la boya, dentro del tubo, y hace su propia red Wi-Fi. La Pi se conecta a ella con un **adaptador Wi-Fi USB** (la Wi-Fi integrada se queda con el internet), le pide a la cámara su "vista previa" (el mismo video chiquito que ve la app del celular) y la cámara empieza a mandarlo por la red. Hay que recordarle cada 2.5 s que alguien sigue viendo (un *keepalive*), o deja de mandar.

`ffmpeg` convierte ese video en imágenes sueltas (15 por segundo). Cada imagen pasa por el detector (el filtro de hoyos o el modelo del Coral) y se convierte a JPEG. El navegador recibe una cadena de JPEG seguidos (MJPEG), que se ve como video, y dibuja encima los recuadros de las fugas; a la tablet le llegan los cuadros con los recuadros ya dibujados.

## Cómo funciona

```mermaid
sequenceDiagram
    participant VID as video.py
    participant GP as GoPro 10.5.5.9
    participant FF as ffmpeg
    participant DET as Detector en el Coral
    participant NAV as Navegador
    VID->>GP: HTTP command/mode?p=0, modo video
    VID->>GP: HTTP execute?p1=gpStream&c1=restart
    loop cada 2.5 s
        VID->>GP: UDP 8554: _GPHD_:0:0:2:0.000000
    end
    GP->>FF: MPEG-TS H.264 432x240 por UDP 8554
    FF->>VID: cuadros RGB 432x240 a 15 fps
    VID->>DET: cuadro
    DET-->>VID: cajas con confianza de 0.5 o más
    VID->>VID: dibuja recuadros y comprime a JPEG
    NAV->>VID: GET /stream.mjpg, por Caddy en /video/
    VID-->>NAV: JPEG tras JPEG, multipart
    Note over VID: sin cuadros 5 s, o 15 s al pedirla,<br/>mata ffmpeg y vuelve a pedir la transmisión
```

```mermaid
flowchart LR
    gp["GoPro HERO4<br/>Wi-Fi ductobot-gopro"] -- "UDP 8554<br/>MPEG-TS" --> ff["ffmpeg<br/>escala y 15 fps"]
    ff -- "RGB crudo" --> lazo["Video._leer"]
    lazo --> det["Detector<br/>filtro de hoyos, Coral, CPU o ninguno"]
    det --> lazo
    lazo --> jpg["último JPEG"]
    jpg --> mjpg["/stream.mjpg"]
    jpg --> snap["/snapshot.jpg"]
    lazo -- "fuga detectada" --> foto["fotos/*.jpg<br/>+ evento en /estado"]
    vig["vigilar<br/>cada 1 s"] -. "mata ffmpeg si se atora" .-> ff
    ka["keepalive<br/>cada 2.5 s"] -. "UDP" .-> gp
```

## Endpoints (puerto 8090)

La web los usa a través de su Caddy en `/video/...` (solo GET, y POST a `/video/captura`).

| Método y ruta | Qué hace |
|---|---|
| `GET /stream.mjpg` | Video en vivo (multipart MJPEG) |
| `GET /snapshot.jpg` | Último cuadro (503 si no hay video) |
| `GET /detecciones` | JSON: `cuadro`, `detecciones` (solo las cajas; la web lo pide cada ~150 ms y las dibuja encima del stream, que viene limpio. La S3 recibe el cuadro con las cajas ya dibujadas y las fotos de fugas se guardan a 864x480 con su caja) |
| `GET /estado` | JSON: `conectada`, `fps`, `ancho`, `alto`, `detector` (`filtro` \| `coral` \| `cpu` \| `sin coral` \| `sin modelo`), `deteccion` (prendido/apagado), `detecciones`, `fotos`, `evento`, `quieta`, `movimiento` |
| `GET /tableta.jpg?n=<cuadro>` | Cuadro para la pantalla de la tablet, con las cajas dibujadas (el receptor lo pide y lo manda por el CH343) |
| `POST /deteccion?on=1\|0` | Prende o apaga el detector (botón Detección de la tablet; solo desde la Pi) |
| `GET /fotos/<archivo>.jpg` | Una foto guardada |
| `POST /captura?origen=manual\|tds\|camara` | Guarda el cuadro actual como foto y regresa `{"foto": "<archivo>.jpg"}`. **Sin** `interno=1` (botón de la web) además publica un evento de fuga manual |

## Eventos de fuga

El servicio de video **no escribe en las bases**: solo guarda la foto y publica el último evento en `/estado`. El receptor lo lee cada segundo y registra la fuga con la distancia de la boya.

| Quién | Cómo llega al receptor |
|---|---|
| Detector | evento `origen=camara` con la detección de mayor confianza; uno por fuga cuando aparece (otro solo si deja de verse 2 s); nunca dos con menos de 3 s entre ellas (`ENTRE_FUGAS_S`) |
| Botón Marcar fuga de la web | `POST /captura` sin `interno` → evento `origen=manual` |
| Receptor (TDS o botón de la tablet) | él mismo pide `POST /captura?origen=...&interno=1` solo para la foto |

Fotos: `fotos/AAAAMMDD-HHMMSS-mmm-<origen>.jpg` (ignoradas por git).

## Coral y modelo

| Situación | `detector` en `/estado` |
|---|---|
| No existe `../modelos/fugas_edgetpu.tflite` | `sin modelo` |
| Modelo compilado para Edge TPU y Coral conectado (`1a6e:089a`, o `18d1:9302` ya cargado) | `coral` |
| Modelo sin compilar, o sin Coral / sin `libedgetpu` | `cpu` (más lento) |
| Modelo compilado para Edge TPU pero el Coral no abre | `sin coral` (video sin detecciones) |
| `DETECTOR=filtro` | `filtro` |

### Una fuga, un registro

Cada fuga se registra una vez. `video.py` la sigue entre cuadros (si se pierde menos de 2 s, es la misma), nunca anuncia dos con menos de 3 s entre ellas (`ENTRE_FUGAS_S`) y, con `movimiento.py`, mide cuánto se mueve la imagen (correlación de fase de OpenCV): las fugas ya registradas se van moviendo en el cuadro igual que la imagen, y un hoyo que aparece donde ya había una fuga registrada (porque el detector la perdió un rato pero la cámara no se movió) no se vuelve a contar. `/estado` también trae `quieta` (la imagen no se ha movido en ~1 s) y `movimiento` (fracción del cuadro por segundo), pensados para un ZUPT de la boya más adelante.

### Dos detectores: filtro (demo) y modelo (campo)

- **`DETECTOR=filtro`** (`filtro_hoyos.py`): sin entrenamiento. Busca manchas oscuras y redondas sobre una superficie clara (los hoyos de la demo, con la cámara de frente a la pared) y solo las reporta si aparecen en el mismo lugar en 3 de los últimos 5 cuadros. Con la luz apagada (brillo promedio del cuadro abajo de `FILTRO_OSCURO`, 60) se invierte y busca la fuga **clara sobre fondo negro**; `FILTRO_INVERTIR=1` o `0` lo fija a mano (por defecto `auto`). No usa el Coral. Se ajusta con `FILTRO_CONTRASTE` (30), `FILTRO_AREA_MIN` (0.0015), `FILTRO_AREA_MAX` (0.12), `FILTRO_REDONDEZ` (0.5) y `FILTRO_RELLENO` (0.75). Es el que se usó en la Expo. Para probarlo sobre fotos: `venv/bin/python filtro_hoyos.py fotos/ /tmp/salida` (deja cada foto con su máscara al lado).
- **`DETECTOR=modelo`** (el de siempre): YOLOv8 en el Coral, para tubos reales en campo.

Para cambiar de modo en la Pi:

```bash
sudo systemctl edit ductobot-video      # escribir, debajo de [Service]:  Environment=DETECTOR=filtro
sudo systemctl restart ductobot-video   # /estado debe decir "detector": "filtro"
```

Para volver al modelo, borrar esa línea (o poner `DETECTOR=modelo`) y reiniciar.

Variables opcionales del servicio: `GOPRO_IP` (10.5.5.9), `VIDEO_PUERTO` (8090), `DETECTOR` (modelo), `MODELO`, `ETIQUETAS`, `UMBRAL` (0.5).

**Dataset para entrenar el modelo (IA-1):** `./capturar_dataset.sh [nombre]` guarda un cuadro cada 0.5 s en `~/dataset-fugas/` mientras se hacen recorridos en el banco (sin cuadros repetidos). El botón **Detección** de la tablet apaga el detector (`POST /deteccion?on=0`, solo desde la Pi) para que los cuadros no lleven cajas dibujadas.

## Preparar la GoPro (una vez)

HERO4 Silver con firmware **HD4.02.05**.

1. **Problema:** con las credenciales de fábrica (después de "Reset Wi-Fi", red `GPxxxxxxxx`) la cámara se queda en modo de emparejamiento y **apaga su Wi-Fi a los 3 minutos**. Este firmware empareja por Bluetooth, no por HTTP: no se puede emparejar desde la Pi.
2. **Solución:** emparejarla **con la app GoPro del celular** desde las credenciales de fábrica (paso 4) y ponerle ahí el nombre y la clave. **No** cambiarle el nombre con la API de la Pi (`wireless/ap/ssid`): funciona por un rato, pero la cámara queda "sin emparejar", sigue pidiendo Pair al prender y la app deja de reconocerla (paso 3 para arreglarlo).
3. **Si se le cambió el nombre por la API y la app ya no la reconoce** ("busca la red de la cámara" aunque ya estés en ella, y no aparece "Reset Wi-Fi" en la cámara): queda a medio configurar. Con la Pi conectada a la cámara (en Pair), regresarle las credenciales de fábrica con el mismo comando: `.../wireless/ap/ssid?ssid=GP<serie>&pw=goprohero` (el SSID de fábrica es `GP` + los últimos 8 dígitos del número de serie de `/gp/gpControl/info`). Luego emparejar con la app desde cero y ponerle ahí el nombre y la clave.
4. **Emparejarla una vez con la app GoPro del celular** (Wireless → GoPro App → Pair, con el PIN de 4 dígitos). En este firmware el emparejamiento va por **Bluetooth**, no hay comando HTTP para hacerlo desde la Pi (se probaron `gpPair`, `wireless/pair/complete`, `wireless/pin`: todos dan "unknown request" o 404). Sin emparejar, al prenderla otra vez **pide Pair** y apaga el Wi-Fi a los 3 min. Ya emparejada, el Wi-Fi se prende normal (Wireless → GoPro App) y la Pi se conecta sola. Cerrar la app del celular mientras la Pi usa la cámara: transmite a un solo cliente.
5. En la Pi: `bash instalar_tx1u.sh` (driver del adaptador, ver abajo) y `bash conectar_gopro.sh` (los corre `instalar.sh`). Crea la conexión `gopro` en el adaptador USB con `never-default`: la Pi queda en `10.5.5.100` y el internet sigue por `wlan0`.

**Ver que funcionó:** `curl http://10.5.5.9/gp/gpControl/status` contesta (la HERO4 no responde `ping`); el log dice `video recibido`; `curl http://localhost:8090/estado` da `"conectada": true`.

## Uso diario

Con la cámara ya emparejada (verificado el 2026-10-18: se apagó y prendió la cámara y el video regresó solo en ~10 s):

1. Prender la Pi (con fuente firme) y la GoPro, en cualquier orden.
2. En la cámara: **Wireless → GoPro App** (ya no pide Pair). Luz azul parpadeando.
3. La Pi se conecta sola a `ductobot-gopro` (conexión `gopro` con `autoconnect` y reintentos sin límite) y el servicio pide la transmisión: el panel **Video en vivo** pasa a EN VIVO.
4. El celular con la app GoPro debe estar **cerrado o con el Wi-Fi apagado**: la HERO4 transmite a un solo cliente.

Recomendado en la cámara: **Setup → Auto Off → Never**, para que no se apague sola durante una corrida.

```mermaid
sequenceDiagram
    participant C as GoPro
    participant N as NetworkManager (Pi)
    participant V as video.py
    C->>C: se prende, Wireless → GoPro App
    N->>C: se une a ductobot-gopro (autoconnect)
    loop cada pocos segundos hasta que conteste
        V->>C: modo video + gpStream restart
    end
    C-->>V: MPEG-TS por UDP 8554
    V->>V: "video recibido": EN VIVO en la web
    Note over C,V: si la cámara se apaga, V detecta 5 s sin video,<br/>reintenta, y N reconecta cuando vuelve la red
```

## Problemas comunes

| Síntoma | Revisar |
|---|---|
| Log: `GoPro no contesta en 10.5.5.9` | ¿Wireless prendido en la cámara (GoPro App)? `nmcli con show --active` debe mostrar `gopro`; `nmcli con up gopro` |
| La Wi-Fi de la cámara se apaga a los 3 min / pide Pair cada vez que se prende | No está emparejada: emparejarla con la app (pasos 2 a 4) |
| La app dice "busca la red de la cámara" aunque ya estás en ella | Le cambiaron el nombre por la API: regresarla a fábrica (paso 3) y emparejar desde cero |
| La Pi no toma la cámara | El celular con la app está conectado a la cámara: cerrar la app o apagar su Wi-Fi |
| Conecta pero nunca llega video (`transmisión pedida; esperando video` repetido) | La cámara está en el menú de ajustes o en modo foto: salir del menú; el servicio pide modo video solo |
| El video se congela cada tanto | Señal débil entre cámara y adaptador; batería de la GoPro; el servicio reinicia solo a los 5 s |
| Sin internet al conectar la GoPro | La conexión `gopro` debe tener `ipv4.never-default yes` |
| No encuentra el adaptador | `nmcli dev` debe listar `wlxc03a55a128bb`; o fijar `GOPRO_IFACE` en `.env`. Si no aparece, ver «Adaptador Wi-Fi» abajo |
| `lsusb` muestra `a69c:5721 aicsemi Aic MSC` | El adaptador sigue en modo CD: falta la regla de udev; correr `bash instalar_tx1u.sh` |
| `dmesg` dice `err_lmac_reqs` o `can't set config #1, error -110` | El chip quedó colgado de un arranque fallido: desconectar y volver a conectar el adaptador |
| La Wi-Fi de la GoPro se cae cuando se conecta el Coral | El Coral está en un puerto **USB 3 (azul)**: su ruido cae en 2.4 GHz y tumba la Wi-Fi del adaptador. Conectarlo en un puerto **USB 2 (negro)** |
| El Coral no abre y `lsusb` se queda en `1a6e:089a` | No le entró el firmware: desconectarlo y conectarlo de nuevo (en USB 2) y reiniciar `ductobot-video` |
| `detector: sin Coral; probando en CPU` | `lsusb` debe mostrar `1a6e:089a` (o `18d1:9302`); instalar `libedgetpu`; modelo compilado con `edgetpu_compiler` |
| La web dice "Cámara sin señal" | `systemctl status ductobot-video`; abrir `http://<pi>:8090/stream.mjpg` directo |

## Mini glosario

- **MPEG-TS / H.264:** el formato en que la GoPro manda su video comprimido.
- **UDP:** forma de mandar datos por la red sin confirmar que llegaron; rápido, bueno para video.
- **Keepalive:** mensaje periódico que le dice a la cámara "sigo aquí".
- **ffmpeg:** programa que convierte video entre formatos; aquí lo pasa a imágenes sueltas.
- **MJPEG:** video hecho de JPEG uno tras otro; el navegador lo muestra sin plugins.
- **Edge TPU / Coral:** acelerador USB que corre redes neuronales compiladas para él.
- **TFLite:** formato de modelo de TensorFlow para dispositivos pequeños.

## Adaptador Wi-Fi (TP-Link Archer TX1U Nano)

La Pi se conecta a la GoPro con un **TP-Link Archer TX1U Nano** (Wi-Fi 6 AX300). Trae un chip **AICSemi AIC8800DW** que Linux no soporta, así que `instalar_tx1u.sh` instala su driver. Se puede repetir sin problema y DKMS lo recompila solo cuando se actualiza el kernel.

| Paso | Qué hace |
|---|---|
| Driver | [shenmintao/aic8800d80](https://github.com/shenmintao/aic8800d80) fijado a un commit, compilado con DKMS. Ya trae el ID USB del TX1U (`3625:0110`) |
| Parche | `aic8800dc-mcu.patch`: sin él, el chip del TX1U (variante «MCU») no arranca y sale `err_lmac_reqs` en `dmesg`. Es el arreglo de [radxa-pkg/aic8800#115](https://github.com/radxa-pkg/aic8800/pull/115) |
| Firmware | `/lib/firmware/aic8800DC/` |
| Modo CD | Al conectarlo se presenta como «memoria USB» (`a69c:5721`, el driver de Windows). La regla `/etc/udev/rules.d/aic.rules` lo expulsa y aparece la Wi-Fi |

**Ver que funcionó:** `lsusb` muestra `3625:0110 AICSemi AIC8800DC`, `ip -br link` lista `wlxc03a55a128bb` y `dmesg` no tiene `err_lmac_reqs`. El driver de [radxa-pkg/aic8800](https://github.com/radxa-pkg/aic8800) **no** sirve con este adaptador; el script lo quita si lo encuentra.
