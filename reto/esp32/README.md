# esp32/ — boya de Ductobot

**Propósito:** el ESP32 que va dentro de la boya. Lee los sensores (IMU y TDS) y manda un paquete a la tablet por **ESP-NOW** cada 500 ms. La tablet le contesta con comandos (luz).

**Estado:** el enlace por radio con la tablet funciona y está probado de punta a punta (boya → S3 → Pi → InfluxDB/MySQL → web), con RSSI de -53 a -65 dBm y 0 % de pérdidas en la mesa. Los **tres sensores ya son reales** (MPU6050, magnetómetro QMC5883L y sonda TDS). Si uno no contesta al arrancar, su valor se simula y el paquete lo marca, y la tablet y la web lo avisan.

| | |
|---|---|
| Entradas | MPU6050 y QMC5883L por I2C, sonda TDS analógica (TDS Meter v1.0), comandos de la tablet por ESP-NOW |
| Salidas | `PaqueteBoya` por ESP-NOW cada 500 ms, LED de enlace en GPIO2, log por el USB |
| Depende de | ESP32 DevKit (ESP32-D0WD-V3, USB CP210x), Arduino core 3.x de pioarduino |

## En palabras simples

La boya no se conecta a ningún Wi-Fi. Grita su paquete al aire (broadcast) en el canal 1 dos veces por segundo, y la tablet, que escucha en el mismo canal, lo recibe. Así no hay que configurar direcciones: cualquier tablet con este firmware oye a cualquier boya con este firmware. La tablet aprende la dirección (MAC) de la boya con el primer paquete y la usa para mandarle órdenes, como prender la luz.

## Enlace con la tablet

```mermaid
sequenceDiagram
    participant B as Boya ESP32
    participant S3 as Tablet ESP32-S3
    participant PI as Raspberry Pi
    B->>B: arranca, escanea I2C, ESP-NOW en canal 1
    loop cada 500 ms
        B->>S3: PaqueteBoya por broadcast
        S3->>S3: aprende la MAC de la boya, RSSI, pérdidas por huecos en seq
        S3->>PI: línea JSON t=tel con "sim"
    end
    loop cada segundo
        S3->>B: ComandoBoya CMD_LATIDO
        B->>B: GPIO2 prendido (se apaga a los 3 s sin latido)
    end
    S3->>B: ComandoBoya CMD_LUZ al tocar el botón Luz
```

El formato está en [`include/paquete_boya.h`](include/paquete_boya.h). **Ese archivo está copiado igual en `reto/esp32-s3/include/`**: si se cambia uno, hay que cambiar el otro y subir `VERSION_PAQUETE`, o la tablet descarta los paquetes.

| Campo de `PaqueteBoya` | Tipo | Significado |
|---|---|---|
| `magia` | uint32 | `0x54435544` ("DUCT"): descarta paquetes ESP-NOW de otros equipos |
| `version` | uint8 | `VERSION_PAQUETE`, hoy 1 |
| `simulado` | uint8 | bits: `1` = movimiento simulado, `2` = TDS simulado |
| `alarma` | uint8 | 1 si TDS > 900 ppm |
| `luz` | uint8 | 1 = luz prendida |
| `seq` | uint32 | sube de 1 en 1; los huecos son paquetes perdidos |
| `uptime_ms` | uint32 | `millis()` de la boya |
| `distancia_m`, `velocidad_ms`, `rumbo_deg`, `tds_ppm` | float | lo que muestra la tablet |
| `temp_agua_c` | float | `NAN` mientras no haya sensor |

Comandos de la tablet (`ComandoBoya`): `CMD_LUZ` (valor 1/0), `CMD_REINICIAR_DISTANCIA` y `CMD_LATIDO` (cada segundo, para el LED de enlace). Si se cambia la placa de la boya, la tablet sigue a la MAC que esté transmitiendo; no hay que reiniciarla.

## Esquemático eléctrico

[![Esquemático de la boya](docs/esquematico_boya.png)](docs/esquematico_boya.svg)

Clic en la imagen para abrir la versión SVG. Se genera con [`docs/esquematico_boya.py`](docs/esquematico_boya.py), que usa schemdraw, igual que el de la tablet. Supone que los tres módulos se alimentan del 3V3 de la DevKit; la placa del TDS también acepta 5 V.

## Pines

| GPIO | Para qué | Nota |
|---|---|---|
| 21 | SDA de la IMU | I2C |
| 22 | SCL de la IMU | I2C |
| 34 | Salida analógica de la sonda TDS | ADC1, solo entrada. El ADC2 no sirve con el radio prendido |
| 2 | LED de enlace | LED azul de la DevKit: prendido al arrancar, luego prendido = la tablet la oye. La luz de la cámara (MOSFET, issue ELE-4) va en `PIN_LUZ`, hoy sin pin |

```mermaid
flowchart LR
    subgraph boya["ESP32 DevKit de la boya"]
        g21["GPIO21 SDA"]
        g22["GPIO22 SCL"]
        g34["GPIO34 ADC1"]
        g2["GPIO2"]
        v33["3V3"]
        gnd["GND"]
    end
    imu["MPU6050 + QMC5883L<br/>I2C"]
    tds["TDS Meter v1.0"]
    luz["LED azul de enlace"]
    g21 --- imu
    g22 --- imu
    v33 --- imu
    g34 --- tds
    v33 --- tds
    g2 --- luz
    gnd --- imu
    gnd --- tds
```

## Sensores: qué falta

Al arrancar, el firmware escanea el I2C e imprime lo que encuentra con su nombre probable (MPU6050/MPU9250/ICM-20948 en 0x68, QMC5883L en 0x0D, HMC5883L en 0x1E, BNO055 en 0x28). Así se sabe qué módulo quedó cableado antes de escribir su driver.

| Sensor | Hoy | Para hacerlo real |
|---|---|---|
| IMU (rumbo, velocidad, distancia) | Simulada: avanza ~0.3 m/s y el rumbo oscila alrededor del este | Cablearla a 21/22, ver qué dirección sale en el escaneo y escribir la lectura en `simular_movimiento()` (issues FW-1 y FW-2) |
| TDS | Simulado: ~250 ppm con una zona sucia entre 6 y 9 m de cada 15 m | Conectar la sonda a GPIO34 y poner `TDS_CONECTADO 1` (falta calibrar y compensar temperatura) |

## Compilar y subir

Desde la laptop, con la boya en el USB (CP210x, sale como COM7):

```bash
cd reto/esp32
pio run -t upload --upload-port COM7
pio device monitor -p COM7
```

En Windows, si la subida se queda trabada sin mostrar nada, es un error de codificación de la barra de progreso de esptool. Se arregla con `set PYTHONUTF8=1` (o `PYTHONUTF8=1` antes del comando en Git Bash).

Abrir el monitor serial **reinicia la boya** (el CP210x mueve RTS/DTR): la tablet ve un hueco de unos segundos y `seq` vuelve a empezar.

Lo que imprime al arrancar:

```text
=== Ductobot boya ===
i2c: escaneando SDA=21 SCL=22
i2c: no hay nada conectado
espnow: listo en canal 1, MAC de la boya E8:6B:EA:CA:45:00
seq=4 dist=1.12 m vel=0.37 rumbo=108 tds=284 alarma=0 luz=0 sim=0x03
```

## Problemas comunes

| Síntoma | Causa y arreglo |
|---|---|
| La tablet dice BOYA SIN SEÑAL | Boya apagada o reiniciándose; las dos tienen que usar el mismo `CANAL_ESPNOW` y la misma `VERSION_PAQUETE` |
| `seq` vuelve a 1 | La boya se reinició (monitor serial abierto, batería baja) |
| Se reinicia sola con `Brownout detector was triggered` al encender el radio | El 3V3 se cae con el pico del Wi-Fi (~400 mA): GND flotante o mal contacto, puerto USB débil, o VIN con menos de ~5 V (el pin 3V3 tiene que medir 3.2–3.4 V). Revisar GND primero |
| El LED azul nunca se prende con batería | La boya no arranca: medir 3V3 y revisar GND común |
| Pérdidas altas | Antena tapada o dentro de agua: la antena tiene que ir arriba de la línea de agua (issue MEC-2) |
