# esp32/ — boya de Ductobot

**Propósito:** el ESP32 que va dentro de la boya. Lee los sensores (IMU y TDS) y manda un paquete a la tablet por **ESP-NOW** cada 500 ms. La tablet le contesta con comandos (latido para el LED de enlace y poner la distancia en 0).

**Estado (versión final):** el enlace por radio con la tablet funciona y está probado de punta a punta (boya → S3 → Pi → InfluxDB/MySQL → web), con RSSI de -53 a -65 dBm y 0 % de pérdidas en la mesa. Los **tres sensores ya son reales** (MPU6050, magnetómetro QMC5883L y sonda TDS). Si uno no contesta al arrancar, su valor se simula y el paquete lo marca, y la tablet y la web lo avisan.

| | |
|---|---|
| Entradas | MPU6050 y QMC5883L por I2C, sonda TDS analógica (TDS Meter v1.0), comandos de la tablet por ESP-NOW |
| Salidas | `PaqueteBoya` por ESP-NOW cada 500 ms, LED de enlace en GPIO2, log por el USB |
| Depende de | ESP32 DevKit (ESP32-D0WD-V3, USB CP210x), Arduino core 3.x de pioarduino |

## En palabras simples

La boya no se conecta a ningún Wi-Fi. Grita su paquete al aire (broadcast) en el canal 1 dos veces por segundo, y la tablet, que escucha en el mismo canal, lo recibe. Así no hay que configurar direcciones: cualquier tablet con este firmware oye a cualquier boya con este firmware. La tablet aprende la dirección (MAC) de la boya con el primer paquete y la usa para mandarle órdenes, como poner la distancia en 0 al empezar una corrida.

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
    S3->>B: ComandoBoya CMD_REINICIAR_DISTANCIA al mantener Nueva corrida
```

El formato está en [`include/paquete_boya.h`](include/paquete_boya.h). **Ese archivo está copiado igual en `reto/esp32-s3/include/`**: si se cambia uno, hay que cambiar el otro y subir `VERSION_PAQUETE`, o la tablet descarta los paquetes.

| Campo de `PaqueteBoya` | Tipo | Significado |
|---|---|---|
| `magia` | uint32 | `0x54435544` ("DUCT"): descarta paquetes ESP-NOW de otros equipos |
| `version` | uint8 | `VERSION_PAQUETE`, hoy 1 |
| `simulado` | uint8 | bits: `1` = movimiento simulado, `2` = TDS simulado |
| `alarma` | uint8 | 1 si TDS > 900 ppm |
| `luz` | uint8 | estado del comando `CMD_LUZ`. Sin uso en la versión final (la luz de la cámara es de buceo, con su propio interruptor); se dejó para no cambiar `VERSION_PAQUETE` |
| `seq` | uint32 | sube de 1 en 1; los huecos son paquetes perdidos |
| `uptime_ms` | uint32 | `millis()` de la boya |
| `distancia_m`, `velocidad_ms`, `rumbo_deg`, `tds_ppm` | float | lo que muestra la tablet |
| `temp_agua_c` | float | `NAN` mientras no haya sensor |

Comandos de la tablet (`ComandoBoya`): `CMD_REINICIAR_DISTANCIA` (botón Nueva corrida), `CMD_LUZ` (valor 1/0; ya no hay botón que lo mande) y `CMD_LATIDO` (cada segundo, para el LED de enlace). Si se cambia la placa de la boya, la tablet sigue a la MAC que esté transmitiendo; no hay que reiniciarla.

## Esquemático eléctrico

[![Esquemático de la boya](docs/esquematico_boya.png)](docs/esquematico_boya.svg)

Clic en la imagen para abrir la versión SVG. Se genera con [`docs/esquematico_boya.py`](docs/esquematico_boya.py), que usa schemdraw, igual que el de la tablet. Supone que los tres módulos se alimentan del 3V3 de la DevKit; la placa del TDS también acepta 5 V.

## Pines

| GPIO | Para qué | Nota |
|---|---|---|
| 21 | SDA de la IMU | I2C |
| 22 | SCL de la IMU | I2C |
| 34 | Salida analógica de la sonda TDS | ADC1, solo entrada. El ADC2 no sirve con el radio prendido |
| 2 | LED de enlace | LED azul de la DevKit: prendido al arrancar, luego prendido = la tablet la oye. `PIN_LUZ` quedó en -1: la luz de la cámara es de buceo y no la controla la boya |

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

## Sensores

Al arrancar, el firmware escanea el I2C e imprime lo que encuentra con su nombre probable (MPU6050/MPU9250/ICM-20948 en 0x68, QMC5883L en 0x0D, HMC5883L en 0x1E, BNO055 en 0x28). Los registros se leen directo con `Wire`, sin librerías, para que se vea qué hace cada sensor (`src/sensores.cpp`).

| Sensor | Cómo se usa | Límites conocidos |
|---|---|---|
| MPU6050 (0x68) | Gravedad para compensar la inclinación de la brújula; aceleración hacia el frente (eje X) integrada a velocidad y distancia. Si está **quieta** 0.4 s, la velocidad vuelve a 0 (ZUPT). El sesgo del giroscopio se mide en el primer segundo (prenderla quieta) y se sigue ajustando mientras está quieta | La distancia acumula error; no quedó validada contra la cinta métrica (FW-2, PRU-3) |
| QMC5883L (0x0D) o HMC5883L (0x1E) | Rumbo compensado por inclinación. Se calibra sola (hard iron) al girarla una vuelta completa y guarda la calibración en la flash | `DECLINACION_DEG` en 0 (norte magnético); `RUMBO_INVERTIDO` si gira al revés |
| Sonda TDS (GPIO34) | mV → ppm con la fórmula del TDS Meter v1.0, `TDS_K` para calibrar | Sin sensor de temperatura: se asume 25 °C; `TDS_K = 1` (sin calibrar, PRU-1) |

Si la IMU o la sonda no contestan al arrancar, ese valor se simula (avanza ~0.3 m/s; TDS ~250 ppm con una zona sucia entre 6 y 9 m de cada 15 m) y el bit correspondiente de `simulado` se prende. `TDS_CONECTADO 0` en `src/main.cpp` simula el TDS a propósito.

## Compilar y subir

Desde la laptop, con la boya en el USB (CP210x, sale como COM7):

```bash
cd reto/esp32
pio run -t upload --upload-port COM7
pio device monitor -p COM7
```

En Windows, si la subida se queda trabada sin mostrar nada, es un error de codificación de la barra de progreso de esptool. Se arregla con `set PYTHONUTF8=1` (o `PYTHONUTF8=1` antes del comando en Git Bash).

Abrir el monitor serial **reinicia la boya** (el CP210x mueve RTS/DTR): la tablet ve un hueco de unos segundos y `seq` vuelve a empezar.

Lo que imprime al arrancar con los sensores conectados (los números son de ejemplo):

```text
=== Ductobot boya ===
i2c: 0x0D  QMC5883L (magnetometro)
i2c: 0x68  MPU6050 / MPU9250 / ICM-20948 (acelerometro + giroscopio)
imu: MPU6050 en 0x68
mag: QMC5883L en 0x0D (el modulo dice HMC5883L pero trae el chip QMC)
mag: calibracion guardada  off=...
espnow: listo en canal 1, MAC de la boya XX:XX:XX:XX:XX:XX
seq=4 dist=0.00 m vel=0.00 rumbo=108 tds=284 ppm (412 mV) a=0.01,0.00,1.00 g luz=0 sim=0x00 enlace=1 quieta=1
```

## Problemas comunes

| Síntoma | Causa y arreglo |
|---|---|
| La tablet dice BOYA SIN SEÑAL | Boya apagada o reiniciándose; las dos tienen que usar el mismo `CANAL_ESPNOW` y la misma `VERSION_PAQUETE` |
| `seq` vuelve a 1 | La boya se reinició (monitor serial abierto, batería baja) |
| Se reinicia sola con `Brownout detector was triggered` al encender el radio | El 3V3 se cae con el pico del Wi-Fi (~400 mA): GND flotante o mal contacto, puerto USB débil, o VIN con menos de ~5 V (el pin 3V3 tiene que medir 3.2–3.4 V). Revisar GND primero |
| El LED azul nunca se prende con batería | La boya no arranca: medir 3V3 y revisar GND común |
| Pérdidas altas | Antena tapada o dentro de agua: la antena tiene que ir arriba de la línea de agua (issue MEC-2) |
