# esp32-s3/ — tablet de Ductobot

**Propósito:** pantalla táctil de 5" que el operador tiene en la superficie, con el dashboard del sistema: sensores de la boya, estado de la Raspberry Pi, fugas y botones. Además es el **puente** entre la boya y la Pi: recibe la telemetría de la boya por ESP-NOW y se la reenvía a la Pi por USB.

**Estado (versión final):** funciona en hardware, en placa soldada. Pantalla, touch, las dos pantallas (Estado y Video), el enlace con la Pi y los botones listos. Recibe a la boya real por **ESP-NOW** con sus sensores reales (si la boya simula alguno, la pantalla lo avisa con "(sensores simulados)") y muestra el video de la GoPro que le manda la Pi.

| | |
|---|---|
| Entradas | paquetes de la boya por ESP-NOW (`enlace_boya.cpp`); mensajes `t=pi` de la Pi por el CH343; toques en la pantalla |
| Salidas | dashboard en la pantalla SSD1963; mensajes `t=tel` (cada 500 ms) y `t=cmd` (botones) a la Pi |
| Depende de | ESP32-S3 DevKitC-1 **N16R8**; módulo SSD1963 800×480 con touch XPT2046; buck de 5 V; Pi con `rasp/receptor/` (o cualquier monitor serial) |

**Stack:** Arduino (core 3.x de [pioarduino](https://github.com/pioarduino/platform-espressif32)) + [LovyanGFX](https://github.com/lovyan03/LovyanGFX) (pantalla y touch) + [LVGL 9.2](https://docs.lvgl.io/9.2/) (interfaz) + [ArduinoJson 7](https://arduinojson.org/) (mensajes con la Pi).

## En palabras simples

Es como una tablet hecha a mano: una placa ESP32-S3 conectada a una pantalla de 5" con **16 cables de datos** (manda un pixel completo de 16 bits en cada pulso, por eso es rápida) y 5 de control, más 4 cables del touch.

- **LovyanGFX** sabe "hablar" con el chip de la pantalla (SSD1963) y con el chip del touch (XPT2046).
- **LVGL** dibuja la interfaz encima: pestañas, tarjetas, la brújula, la gráfica de TDS y los botones. Es como un "Android de juguete" para microcontroladores.
- Todos los números que se ven salen de una sola estructura, `estado` (`include/estado.h`). Quien quiera mostrar un dato nuevo, lo agrega ahí.
- Por el mismo cable USB que se usa para programarla (el del **CH343**), la S3 manda la telemetría a la Pi como texto JSON, una línea cada 500 ms, y recibe de la Pi su estado cada segundo y, en la pantalla Video, los cuadros de la GoPro en JPEG. Se puede ver con cualquier monitor serial a 2 Mbaud.

El touch es **resistivo**: funciona por presión, no por contacto como un celular. Se usa con la **uña o un stylus**. Quitar la película de fábrica de la pantalla.

## Hardware

| Pieza | Detalle |
|---|---|
| Placa | ESP32-S3 DevKitC-1 **N16R8**: 16 MB de flash, 8 MB de PSRAM octal |
| Puerto USB que se usa | **CH343** (USB-UART, UART0). Programa, logs y enlace con la Pi |
| Puerto USB que **no** se usa | El nativo (USB-OTG). Tumbó la laptop con Windows dos veces (pantallazo azul `0xEF`). Nunca conectarlo a la laptop |
| Pantalla | Módulo 5" **SSD1963**, 800×480, bus paralelo 8080 de 16 bits (RGB565) |
| Touch | **XPT2046** resistivo, por SPI, leído por presión (sin IRQ) |
| Alimentación | LiPo 3S → buck 5 V 3 A → riel de 5 V de la placa soldada (la Pi va en su propio buck) |

## Conexiones

### Bus de la pantalla y touch

| GPIO S3 | Pin del módulo | Función |
|---|---|---|
| 4 | DB0 | dato bit 0 |
| 5 | DB1 | dato bit 1 |
| 6 | DB2 | dato bit 2 |
| 7 | DB3 | dato bit 3 |
| 15 | DB4 | dato bit 4 |
| 16 | DB5 | dato bit 5 |
| 17 | DB6 | dato bit 6 |
| 18 | DB7 | dato bit 7 |
| 8 | DB8 | dato bit 8 |
| 3 | DB9 | dato bit 9 |
| 9 | DB10 | dato bit 10 |
| 10 | DB11 | dato bit 11 |
| 11 | DB12 | dato bit 12 |
| 12 | DB13 | dato bit 13 |
| 13 | DB14 | dato bit 14 |
| 14 | DB15 | dato bit 15 |
| 39 | WR | pulso de escritura |
| 40 | RS | comando (bajo) o dato (alto) |
| 41 | CS | selección del chip |
| 42 | REST | reset del SSD1963 |
| 48 | RD | pulso de lectura. **Tiene que estar conectado**: sin él no se lee el ID. GPIO48 también maneja el LED WS2812 de la DevKit: los pulsos de RD lo prenden, y el firmware lo apaga al arrancar (`apagar_led_rgb()`) |
| 47 | T_CLK | reloj SPI del touch |
| 21 | T_DIN | MOSI del touch |
| 1 | T_DO | MISO del touch |
| 2 | T_CS | selección del touch |
| 38 | T_IRQ | cableado pero **no se usa**: nunca bajó al tocar; el touch se lee por presión |

No usar para otra cosa: GPIO 0 (arranque), 45 y 46 (strapping), 35–37 (los usa la PSRAM octal).

### Alimentación

| Pin | Va a | Por qué |
|---|---|---|
| Módulo `5V` | 5 V del buck | **Obligatorio**: alimenta el panel y el backlight |
| Módulo `LED_A` | 5 V del buck, **sin resistencia** | Entra a un driver boost del backlight; sin él no prende la luz |
| Módulo `3.3V` | 3V3 de la S3 | Lógica del módulo. Sin él la lógica recibe ~2.3 V "parásitos" por los pines del bus y salen líneas |
| Capacitores en el `5V` del módulo, pegados a su conector | 1000 µF electrolítico + 2.2 µF cerámico, a GND | Sin ellos el rizo del buck se ve como **barras blancas que se mueven** |
| GND | común: S3, módulo, buck y Pi | Sin él el bus lee `0000` y el SSD1963 no contesta |
| Resistencia **4.7 kΩ entre GPIO0 y 3V3** | en la S3 | Sin ella, al encender desde el buck la S3 arrancaba en **modo descarga** |
| S3 `5V` | 5 V del buck | Es **solo entrada**: el pad `IN-OUT` de la placa está abierto, el 5 V del USB no sale por ahí |

Los rieles de la protoboard pueden estar **partidos a la mitad**: revisar continuidad con el multímetro, **siempre con todo apagado**.

```text
LiPo 3S (12.6 V llena) ──► buck 5 V 3 A ──► riel +5 V ─┬─► módulo 5V ──┬── 1000 µF ── GND
                                                       │               └── 2.2 µF  ── GND
                                                       ├─► módulo LED_A (directo, sin resistencia)
                                                       └─► S3 pin 5V

S3 3V3 ──┬─► módulo 3.3V
         └── 4.7 kΩ ── GPIO0

GND: buck ── S3 ── módulo ── Pi   (todos juntos)
```

### Diagrama de cableado

```mermaid
flowchart LR
    lipo["LiPo 3S<br/>12.6 V llena"] --> buck["Buck 5 V 3 A"]
    buck -- "+5 V" --> riel["Riel +5 V<br/>protoboard"]
    riel --> caps["Capacitores<br/>1000 µF + 2.2 µF"]
    caps --> m5["Módulo: 5V"]
    riel --> mled["Módulo: LED_A"]
    riel --> s35["S3: pin 5V"]
    subgraph s3["ESP32-S3 N16R8"]
        s35
        s33["3V3"]
        gpio0["GPIO0"]
        bus["GPIO 4-18, 3, 8-14<br/>DB0 a DB15"]
        ctl["GPIO 39, 40, 41, 42, 48<br/>WR, RS, CS, REST, RD"]
        tpins["GPIO 47, 21, 1, 2<br/>T_CLK, T_DIN, T_DO, T_CS"]
        ch343["USB del CH343"]
    end
    subgraph modulo["Módulo SSD1963 5 pulgadas"]
        m5
        mled
        m33["3.3V"]
        ssd["SSD1963<br/>800x480"]
        xpt["XPT2046<br/>touch"]
    end
    s33 --> m33
    s33 -- "pull-up 4.7 kΩ" --> gpio0
    bus -- "16 bits paralelo" --> ssd
    ctl --> ssd
    tpins -- "SPI" --> xpt
    ch343 -- "cable USB<br/>/dev/ttyACM0" --> pi["Raspberry Pi 5"]
    gnd["GND común<br/>buck, S3, módulo, Pi"]
```

### Esquemático eléctrico

[![Esquemático de la pantalla a la S3](docs/esquematico_pantalla.png)](docs/esquematico_pantalla.svg)

Clic en la imagen para abrir la versión SVG, que se puede ampliar sin perder calidad. Se genera con [`docs/esquematico_pantalla.py`](docs/esquematico_pantalla.py), que usa schemdraw. Si cambia un pin, se edita la lista `FILAS` y se vuelve a correr el script.

### Diagrama pin a pin: pantalla ↔ S3

Cada renglón es un cable. A la izquierda (azul) está el pin de la S3 y a la derecha (verde) el pin del módulo SSD1963. Los nombres del módulo son los que trae impresos junto al conector. La línea punteada es T_IRQ, que está cableada pero no se usa.

```mermaid
flowchart LR
    classDef s3 fill:#1c4f8a,stroke:#0d2b4d,color:#fff
    classDef mod fill:#2b7a3d,stroke:#14431f,color:#fff
    classDef pwr fill:#a8321e,stroke:#5c1a0f,color:#fff
    classDef gnd fill:#333,stroke:#000,color:#fff

    subgraph datos["Bus de datos: 16 bits en paralelo (RGB565)"]
        direction LR
        g4["GPIO 4"]:::s3 --- db0["DB0"]:::mod
        g5["GPIO 5"]:::s3 --- db1["DB1"]:::mod
        g6["GPIO 6"]:::s3 --- db2["DB2"]:::mod
        g7["GPIO 7"]:::s3 --- db3["DB3"]:::mod
        g15["GPIO 15"]:::s3 --- db4["DB4"]:::mod
        g16["GPIO 16"]:::s3 --- db5["DB5"]:::mod
        g17["GPIO 17"]:::s3 --- db6["DB6"]:::mod
        g18["GPIO 18"]:::s3 --- db7["DB7"]:::mod
        g8["GPIO 8"]:::s3 --- db8["DB8"]:::mod
        g3["GPIO 3"]:::s3 --- db9["DB9"]:::mod
        g9["GPIO 9"]:::s3 --- db10["DB10"]:::mod
        g10["GPIO 10"]:::s3 --- db11["DB11"]:::mod
        g11["GPIO 11"]:::s3 --- db12["DB12"]:::mod
        g12["GPIO 12"]:::s3 --- db13["DB13"]:::mod
        g13["GPIO 13"]:::s3 --- db14["DB14"]:::mod
        g14["GPIO 14"]:::s3 --- db15["DB15"]:::mod
    end

    subgraph control["Control del SSD1963"]
        direction LR
        g39["GPIO 39"]:::s3 -- "escritura" --- wr["WR"]:::mod
        g40["GPIO 40"]:::s3 -- "comando / dato" --- rs["RS"]:::mod
        g41["GPIO 41"]:::s3 -- "selección" --- cs["CS"]:::mod
        g42["GPIO 42"]:::s3 -- "reset" --- rest["REST"]:::mod
        g48["GPIO 48"]:::s3 -- "lectura (obligatorio)" --- rd["RD"]:::mod
    end

    subgraph touch["Touch XPT2046 por SPI"]
        direction LR
        g47["GPIO 47"]:::s3 -- "reloj" --- tclk["T_CLK"]:::mod
        g21["GPIO 21"]:::s3 -- "MOSI" --- tdin["T_DIN"]:::mod
        g1["GPIO 1"]:::s3 -- "MISO" --- tdo["T_DO"]:::mod
        g2["GPIO 2"]:::s3 -- "selección" --- tcs["T_CS"]:::mod
        g38["GPIO 38"]:::s3 -. no se usa .- tirq["T_IRQ"]:::mod
    end

    subgraph energia["Alimentación"]
        direction LR
        buck["Buck 5 V 3 A"]:::pwr -- "con capacitores<br/>1000 µF + 2.2 µF" --- m5["5V"]:::mod
        buck -- "directo, sin resistencia" --- led["LED_A"]:::mod
        buck --- s5["5V de la S3"]:::s3
        s33["3V3 de la S3"]:::s3 --- m33["3.3V"]:::mod
        s33 -- "4.7 kΩ" --- g0["GPIO 0"]:::s3
        tierra["GND común<br/>buck, S3, Pi"]:::gnd --- mgnd["GND"]:::mod
    end
```

Resumen del bus por grupos, útil para cablear con jumpers de colores:

| Grupo | GPIO de la S3, en orden | Pines del módulo |
|---|---|---|
| Datos bajos | 4, 5, 6, 7, 15, 16, 17, 18 | DB0 … DB7 |
| Datos altos | 8, 3, 9, 10, 11, 12, 13, 14 | DB8 … DB15 |
| Control | 39, 40, 41, 42, 48 | WR, RS, CS, REST, RD |
| Touch | 47, 21, 1, 2, (38) | T_CLK, T_DIN, T_DO, T_CS, (T_IRQ) |
| Energía | 5V, 3V3, GND | 5V + LED_A, 3.3V, GND |

Ojo con DB8 y DB9: van a GPIO **8** y **3**, no en orden. Si están al revés, la pantalla sí prende (los comandos solo usan DB0–DB7), pero los tonos de verde salen mal (en RGB565 los bits 5 a 10 son el verde).

## Cómo está armado el firmware

| Archivo | Qué es |
|---|---|
| `platformio.ini` | Placa N16R8, Arduino de pioarduino, configuración de LVGL por flags, librerías |
| `include/pantalla.h` | Pines, bus de 16 bits a 10 MHz, panel en modo 18 bits, touch sin IRQ (clase `Pantalla` de LovyanGFX) |
| `include/estado.h` | `EstadoSistema estado`: todo lo que muestra la pantalla |
| `include/paquete_boya.h` | Formato de los mensajes ESP-NOW con la boya. **Copia exacta** de `reto/esp32/include/paquete_boya.h` |
| `include/ui.h` | Funciones de la UI y los botones (`Boton`) |
| `src/main.cpp` | `setup()` / `loop()`: espera al SSD1963, calibra el touch, arranca LVGL; flags de compilación |
| `src/ui.cpp` | El dashboard en LVGL (encabezado, Estado, Video). Colores de marca y umbrales de TDS arriba del archivo |
| `src/fuentes/` | Open Sans (la letra del manual de marca) convertida para LVGL en 14, 18, 24, 32 y 48 px, con los íconos `LV_SYMBOL_*` incluidos. Son archivos generados: ver [Colores y letra](#colores-y-letra) |
| `src/logo_ductobot.c` | Logo oficial (35×40, RGB565 + transparencia) para el encabezado |
| `src/enlace_pi.cpp` | Protocolo JSON con la Pi |
| `src/enlace_boya.cpp` | ESP-NOW: recibe los paquetes de la boya, calcula RSSI y pérdidas, le manda los comandos (latido, reiniciar distancia) |
| `src/video.cpp` | Recibe los cuadros JPEG de la Pi, los decodifica y los pinta en la ventana de 480×270 |
| `src/simulacion.cpp` | Boya falsa dentro de la S3 (ciclo de 60 s), solo con `USAR_SIMULACION 1` para probar sin boya |
| `referencia_espidf/` | Primera versión en ESP-IDF y **todo lo que se aprendió del hardware** |

```mermaid
flowchart TB
    main["main.cpp<br/>setup y loop"]
    pant["pantalla.h<br/>clase Pantalla, LovyanGFX<br/>bus 16 bits + XPT2046"]
    esperar["esperar_pantalla<br/>lee el ID hasta 01 57 61"]
    cal["calibrar_touch<br/>guardado en NVS con Preferences"]
    ui["ui.cpp<br/>LVGL 9: encabezado,<br/>pantallas Estado y Video"]
    sim["simulacion.cpp<br/>cada 250 ms"]
    boya_rx["enlace_boya.cpp<br/>ESP-NOW, canal 1"]
    boya["ESP32 de la boya"]
    enl["enlace_pi.cpp<br/>JSON por Serial a 2 Mbaud"]
    est[("estado.h<br/>EstadoSistema estado")]
    pi["Raspberry Pi<br/>receptor.py"]

    main --> esperar
    main --> pant
    main --> cal
    main --> ui
    main -- "si USAR_SIMULACION" --> sim
    main --> enl
    main -- "si no USAR_SIMULACION" --> boya_rx
    boya -- "PaqueteBoya cada 500 ms" --> boya_rx
    boya_rx -- "latido y reiniciar distancia" --> boya
    boya_rx -- "datos de la boya" --> est
    sim -- "boya falsa" --> est
    enl -- "estado de la Pi" --> est
    est -- "timer de 250 ms" --> ui
    ui -- "flush_cb y touch_cb" --> pant
    ui -- "ui_boton_presionado" --> main
    main -- "enlace_pi_boton" --> enl
    enl <-->|"USB CH343"| pi
```

Qué pasa al encender:

```mermaid
sequenceDiagram
    participant S3 as ESP32-S3
    participant LCD as SSD1963
    participant NVS as Flash NVS
    participant PI as Pi
    S3->>LCD: reset y comando 0xA1, leer ID
    LCD-->>S3: 01 57 61, si no, reintenta cada 200 ms hasta 10 s
    S3->>LCD: lcd.init, rotación, pantalla negra
    S3->>NVS: hay calibración para esta rotación
    alt no hay o hay un dedo en la pantalla
        S3->>LCD: pantalla de calibración, 4 flechas
        S3->>NVS: guarda touch_cal y touch_rot
    end
    S3->>S3: ui_iniciar, LVGL con 2 buffers de 800x48
    loop cada 5 ms
        S3->>S3: paquetes de la boya por ESP-NOW, lv_timer_handler
        S3->>PI: t=tel cada 500 ms
        PI-->>S3: t=pi cada 1 s
    end
```

La espera del ID existe porque, si todo prende a la vez, la S3 arranca antes de que el módulo se estabilice (capacitores cargando) y la inicialización se pierde: pantalla blanca.

## Protocolo con la Pi

Una línea de JSON por mensaje, a **2 Mbaud** (`BAUDIOS_PI` en `include/estado.h`; tan rápido por el video), por el CH343 (`Serial` = UART0). Los mensajes de diagnóstico (`Serial.println` normales) no empiezan con `{` y la Pi solo los muestra en su log.

| Dirección | Tipo | Cada | Ejemplo |
|---|---|---|---|
| S3 → Pi | `tel` telemetría | 500 ms | `{"t":"tel","seq":123,"boya":1,"dist":12.34,"vel":0.31,"rumbo":245.0,"tds":350,"alarma":0,"rssi":-62,"perd":0.3,"sim":3}` |
| S3 → Pi | `cmd` botón | al tocar | `{"t":"cmd","boton":"captura","activo":0}` |
| S3 → Pi | `vid` cuadro dibujado | por cuadro, con la pantalla Video abierta | `{"t":"vid","ok":57}` |
| Pi → S3 | cuadro de video (binario) | cuando la S3 confirma el anterior | `0x01 "V"` + largo uint32 little endian + JPEG |
| Pi → S3 | `pi` estado y heartbeat | 1 s | `{"t":"pi","gopro":1,"coral":1,"inet":1,"tailscale":1,"fps":14.5,"temp":55.2,"det":0,"fugas":2,"fuga_m":7.3}` |

| Campo | Mensaje | Significado |
|---|---|---|
| `seq` | tel | número de paquete de la boya |
| `boya` | tel | 1 = llegan datos de la boya |
| `dist` | tel | distancia recorrida (m) |
| `vel` | tel | velocidad (m/s) |
| `rumbo` | tel | brújula en grados: 0 = N, 90 = E |
| `tds` | tel | sólidos disueltos (ppm) |
| `alarma` | tel | 1 si TDS > 900 |
| `rssi`, `perd` | tel | señal de la boya (dBm) y paquetes perdidos (%) |
| `sim` | tel | qué simula la boya: 1 = movimiento, 2 = TDS, 3 = los dos, 0 = todo real. Solo se guarda en InfluxDB y la web muestra un aviso |
| `boton` | cmd | `estado`, `captura` (= Marcar fuga), `deteccion` (`activo` 1/0), `corrida` (Nueva corrida) |
| `activo` | cmd | 1/0 para el botón de encendido/apagado (Detección) |
| `gopro`, `coral`, `inet`, `tailscale` | pi | 1/0 de cada cosa en la Pi |
| `fps`, `det` | pi | cuadros por segundo del video y detecciones en el cuadro actual |
| `temp` | pi | temperatura del CPU de la Pi (°C) |
| `fugas`, `fuga_m` | pi | fugas de esta corrida y distancia de la última (-1 = ninguna) |

Si no llega un `t=pi` en **2.5 s**, la pantalla marca **PI SIN ENLACE**. Para probar sin Pi: abrir un monitor serial y pegar un mensaje `t=pi` a mano.

## Pantallas

El **encabezado** se ve siempre: logo y nombre DUCTO-BOT, pestañas **ESTADO** / **VIDEO**, LEDs **PI** y **BOYA** (verde = enlace bien) y un reloj con el tiempo desde que arrancó. Debajo aparece una franja roja si falta la Pi o la boya. Un círculo amarillo sigue al dedo mientras se toca (sirve para ver si la calibración es buena).

| Pantalla | Qué muestra |
|---|---|
| **Estado** | Tarjeta **SENSORES**: brújula con aguja, rumbo («245° SO»), distancia, velocidad, TDS en color (verde < 600, ámbar 600–900, rojo > 900), caja de alarma y la señal de la boya. Tarjeta **RASPBERRY PI 5**: chips GoPro, Coral, Internet, Tailscale, FPS de inferencia, detecciones y barra de temperatura del CPU. Abajo, **TDS A LO LARGO DE LA TUBERÍA**: un punto cada 10 cm, el eje X crece de 10 en 10 m y se borra al empezar otra corrida; junto a ella, cuántas fugas van y a qué metro fue la última |
| **Video** | Video de la GoPro en 480×270 (la Pi lo manda por el CH343) con las detecciones dibujadas. Botones: **Estado** (regresa), **Marcar fuga** (la Pi registra una fuga manual con foto y metro), **Detección ON/OFF** (prende o apaga el detector de la Pi) y **Nueva corrida** (mantener presionado 1 s: la boya pone la distancia en 0 y la Pi abre una corrida nueva). La luz de la cámara es una luz de buceo con su propio interruptor: no tiene botón |

### Colores y letra

Siguen el manual de marca (está en `notes/`, fuera del repo): azul `#0092D4` para rellenos (pestaña activa, línea del encabezado, botones), celeste `#99DDF8` para lo que se destaca sobre fondo oscuro (aguja, FPS, gráfica de TDS) y blanco para el texto; el fondo es el azul muy oscuro del tema "Pits" de la web. Verde, ámbar y rojo se quedan porque significan algo (TDS, enlaces, alarmas). Todo está en los `#define C_...` de `src/ui.cpp`.

La letra es **Open Sans** (SemiBold en 14 y 18 px, Bold en 24, 32 y 48). LVGL no lee archivos de fuente, por eso se convierten a `.c` con [lv_font_conv](https://github.com/lvgl/lv_font_conv) (la herramienta oficial de LVGL). Solo hace falta repetirlo para agregar un tamaño o letras; el comando exacto de cada una está en la línea `Opts:` al inicio de su archivo. La de 48 px solo tiene dígitos, punto y guion, para no gastar flash.

## Touch y calibración

- **Primera vez:** pide calibrar. Tocar **la punta** de cada una de las 4 flechas, con la uña o un stylus. Queda guardado en la flash (NVS, clave `touch_cal`).
- **Recalibrar:** mantener presionado el **reloj** (arriba a la derecha) 3 s, o tener el dedo en la pantalla al encender o al presionar RST (pide soltar primero).
- **Rotación:** al cambiar `PANTALLA_ROTACION` se recalibra solo (la calibración se guarda junto con su rotación).
- Si el círculo amarillo no cae bajo el dedo, recalibrar con más cuidado.

## Compilar y subir

**Desde la laptop** (PlatformIO en VS Code o en terminal), siempre por el puerto del **CH343**:

```bash
cd reto/esp32-s3
pio run -t upload --upload-port COMxx     # Windows (ver el COM en el Administrador de dispositivos)
pio device monitor -p COMxx               # logs a 2 Mbaud (monitor_speed de platformio.ini)
```

**Desde la Pi** (la S3 conectada a la Pi por el CH343), lo normal en el laboratorio:

```bash
cd ~/Proyecto_IOT && git pull
reto/rasp/flashear.sh
```

`flashear.sh` detiene el receptor (dos programas no pueden abrir el mismo puerto), compila, sube y vuelve a prender el receptor. La primera vez instala PlatformIO en `reto/pio-venv/` y tarda varios minutos.

**Ver que funcionó:** en el monitor serial salen `pantalla: SSD1963 listo`, `touch: calibracion cargada` y `dashboard listo`, y luego `vivo t=...` cada 10 s.

## Opciones de compilación

| Opción | Dónde | Valores |
|---|---|---|
| `USAR_SIMULACION` | `src/main.cpp` | `0` = boya real por ESP-NOW (por defecto); `1` = boya falsa dentro de la S3, para probar la pantalla sin boya |
| `PRUEBA_TOUCH` | `src/main.cpp` | `1` = al arrancar, 20 s imprimiendo lecturas crudas del touch y el estado de T_IRQ, con un punto rojo donde se toca |
| `PANTALLA_ROTACION` | `include/pantalla.h` | `0` = horizontal (por defecto); `2` = girada 180° |
| `freq_write` | `include/pantalla.h` | 10 MHz, estable en protoboard; subir con cuidado |
| Umbrales de TDS | `src/ui.cpp` | `TDS_REGULAR 600`, `TDS_MALO 900`, `TDS_MAX_GRAFICA 1200` |

## Problemas comunes

| Síntoma | Revisar |
|---|---|
| Pantalla blanca | El SSD1963 no contestó. En el log: `el SSD1963 no contesta`. Revisar 3.3 V del módulo, GND común, cables del bus y RD (GPIO48) |
| Log: `el SSD1963 no contesta` / ID en `0000` | GND común entre S3, módulo y buck; RD conectado; continuidad de los rieles (con todo apagado) |
| Barras blancas que se mueven | Faltan o están lejos los capacitores del `5V` del módulo (1000 µF + 2.2 µF pegados al conector) |
| Líneas o colores raros | Falta el pin `3.3V` del módulo; o batería baja (menos de ~10.5 V) |
| Estática en movimiento | Panel en modo de 24 bits: debe ser 18 bits (`data_width = 0x08` en `pantalla.h`) |
| Rojo y azul cambiados | `cfg.rgb_order` en `pantalla.h` |
| No arranca desde el buck; en el log `boot:0x0` / modo descarga | Falta la resistencia de 4.7 kΩ entre GPIO0 y 3V3 |
| Se reinicia cada vez que la Pi abre el puerto | El programa que abre el puerto debe apagar DTR y RTS (el receptor ya lo hace) |
| Backlight apagado | `LED_A` al 5 V |
| El touch no responde | Es resistivo: presionar con la uña; quitar la película de fábrica; probar `PRUEBA_TOUCH 1` |
| El touch toca en otro lugar | Recalibrar (reloj 3 s); tocar exactamente la punta de cada flecha |
| La Pi no encuentra la S3 | Cable al puerto CH343, no al nativo; `ls /dev/ttyACM*` en la Pi |
| Pantallazo azul en la laptop | Se conectó el USB nativo. No hacerlo |
| LED RGB de la placa prendido | GPIO48 es RD de la pantalla y también el LED; `apagar_led_rgb()` lo apaga después de `lcd.init()`. Si se vuelve a prender, algo leyó de la pantalla (RD) |

## Mini glosario

- **SSD1963:** el chip controlador dentro del módulo de pantalla; guarda la imagen y la manda al panel.
- **Bus paralelo 8080 de 16 bits:** 16 cables de datos más WR/RS/CS/RD; cada pulso de WR escribe un pixel completo.
- **RGB565:** color en 16 bits: 5 de rojo, 6 de verde, 5 de azul.
- **XPT2046:** el chip del touch resistivo; mide dónde y con cuánta presión se toca.
- **LovyanGFX:** librería de Arduino que maneja la pantalla y el touch.
- **LVGL:** librería para interfaces gráficas (pestañas, botones, gráficas) en microcontroladores.
- **NVS / Preferences:** pedacito de la flash donde se guardan datos que sobreviven al apagado (la calibración del touch).
- **PSRAM:** memoria RAM extra (8 MB) de la placa N16R8.
- **Modo descarga:** modo en el que la S3 espera un programa nuevo en vez de correr el suyo; se activa si GPIO0 está en bajo al arrancar.
- **Pull-up:** resistencia a 3V3 que deja un pin en alto cuando nadie lo maneja.
- **Buck:** convertidor que baja el voltaje de la batería a 5 V con poco desperdicio.
