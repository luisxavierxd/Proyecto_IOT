# Manual del operador de Ductobot

Para quien opera Ductobot en una prueba o en la Expo, aunque no haya armado el sistema. Lo técnico está en los README de cada carpeta; aquí solo va lo que se hace con las manos y lo que se ve.

**Qué hay:**

| Equipo | Qué es | Cómo se prende |
|---|---|---|
| **Handheld** | Raspberry Pi 5, tablet táctil (ESP32-S3 + pantalla de 5"), Coral y adaptador Wi-Fi, con su LiPo 3S | interruptor general; la Pi 5 además con su **botón de encendido** |
| **Boya** | ESP32 con IMU, brújula y sonda TDS, con su batería de 2 celdas | interruptor de la boya |
| **GoPro HERO4** | cámara en el holder de la boya | su botón; Wi-Fi en modo **GoPro App** |
| **Luz de buceo** | luz junto a la cámara | su propio interruptor (el sistema no la controla) |

---

## 1. Antes de salir (cargar y revisar)

- [ ] LiPo 3S del handheld cargada: **12.6 V llena**. Si marca menos de **11.1 V**, cargarla antes de la prueba. Nunca usarla abajo de 10.5 V.
- [ ] Batería de la boya cargada.
- [ ] Batería de la GoPro cargada (y una de repuesto).
- [ ] Luz de buceo cargada.
- [ ] Alarma de LiPo (buzzer) puesta en el conector de balanceo, si la hay.
- [ ] Laptop o celular con **Tailscale** prendido, para ver el dashboard.

## 2. Encendido (en este orden)

1. **Handheld:** prender el interruptor general.
   - Si la Pi solo muestra el **LED rojo fijo** y no pasa a verde, está en espera: **presionar el botón de encendido de la Pi 5** (junto al conector USB-C).
   - La tablet muestra el dashboard en unos segundos. El LED **PI** del encabezado se pone verde cuando la Pi terminó de arrancar (1 a 2 min).
2. **Boya:** prenderla **quieta, sobre la mesa o flotando sin moverla**, y no moverla durante **1 segundo**: en ese segundo mide el sesgo del giroscopio. Si se mueve, la distancia sale mal; se arregla apagándola y prendiéndola otra vez.
   - El **LED azul** de la boya se prende un instante al arrancar, se apaga, y se queda **prendido** cuando la tablet la está recibiendo.
   - En la tablet, el LED **BOYA** se pone verde.
3. **GoPro:** prenderla y dejarla en **Wireless → GoPro App**. La Pi se conecta sola en unos segundos (no hay que hacer nada). El video aparece en la pantalla **Video** de la tablet y en la web.
4. **Luz de buceo:** prenderla con su interruptor.
5. **Revisión:** desde una laptop con Tailscale, `ssh iot@pi5-iot` y correr:

   ```bash
   ~/Proyecto_IOT/reto/rasp/check.sh
   ```

   Tiene que terminar en **Todo listo**. Lo que salga en rojo trae al lado qué hacer.

## 3. Hacer un recorrido

1. En la tablet, ir a **Video** (pestaña de arriba).
2. Poner la boya en la entrada del tubo, quieta.
3. **Mantener presionado 1 segundo "Nueva corrida"**. Aparece *Nueva corrida: distancia en 0*. Con eso:
   - la boya pone su distancia en 0,
   - la Pi empieza una corrida nueva (todo lo que siga queda separado del recorrido anterior).
   - Un toque corto no hace nada (solo avisa que hay que mantenerlo), para que no se reinicie por accidente.
4. Soltar la boya para que avance con el agua.
5. Mientras avanza:
   - **Marcar fuga**: tocarlo cuando se vea una fuga en el video. La Pi guarda la foto y el metro donde va la boya.
   - Las fugas por **TDS** (agua sucia, más de 900 ppm) y por la **cámara** se registran solas. En el banco de la demo la Pi usa el **filtro de hoyos** (`DETECTOR=filtro`), que funciona con la luz prendida (hoyo oscuro sobre fondo claro) y con la luz apagada (fuga clara sobre fondo negro). Cada fuga cuenta una sola vez aunque siga en el video.
   - **Detección ON/OFF**: apaga o prende el detector de la cámara (por ejemplo, si marca fugas falsas con un reflejo).
6. Al llegar al final, sacar la boya. Para el siguiente recorrido, regresar al paso 2.

**Qué se ve en la tablet:**

| Pantalla | Qué muestra |
|---|---|
| **Estado** | brújula y rumbo, distancia, velocidad, TDS con su color (verde < 600, ámbar 600–900, rojo > 900 ppm), señal y pérdidas de la boya, estado de la Pi (GoPro, Coral, internet, Tailscale, temperatura), número de fugas |
| **Video** | video de la GoPro con las detecciones, y los botones |

Mantener presionado el reloj del encabezado 3 s borra la calibración del touch y reinicia la tablet (pide tocar 4 flechas). Solo si el touch quedó desfasado.

## 4. Ver los datos y sacar el reporte

| Dónde | Dirección | Quién |
|---|---|---|
| Dashboard del equipo | https://pi5-iot.taila98768.ts.net (o `http://<ip de la pi>:8088` en la misma red) | el equipo, con Tailscale |
| Dashboard público (solo lectura) | https://ductobot.dev | jueces y visitantes, sin login |
| Grafana | https://pi5-iot.taila98768.ts.net:8443 | el equipo |

- Arriba, el selector **Corrida** elige el recorrido (por defecto el último, en vivo).
- **Reporte** abre en otra pestaña el reporte del recorrido: distancia, fugas con foto y metro, perfil de TDS a lo largo de la tubería. **Imprimir / guardar como PDF** lo guarda; también se descargan la telemetría y las fugas en **CSV** (se abren en Excel).

## 5. Apagado

1. Apagar la GoPro y la luz de buceo.
2. Apagar la boya. Secarla antes de guardarla.
3. Apagar la Pi **por software** para no dañar la tarjeta: `ssh iot@pi5-iot` y `sudo poweroff`. Esperar a que el LED de la Pi quede **rojo fijo** (unos 10 s).
4. Apagar el interruptor general del handheld y desconectar la LiPo.
5. Cargar las baterías.

Los datos no se pierden al apagar: se respaldan solos todos los días a las 3:00 (o a mano con `~/Proyecto_IOT/reto/rasp/respaldar.sh`).

## 6. Si algo falla

| Síntoma | Qué hacer |
|---|---|
| La Pi solo tiene el LED rojo fijo | Está en espera: botón de encendido de la Pi 5 |
| Todo falla a la vez: rayas en la pantalla, Wi-Fi que se cae, la Pi no contesta | **Batería baja**. Medir la LiPo (menos de 10.5 V = cargar). `check.sh` avisa si hubo bajones de voltaje |
| La tablet dice **PI SIN ENLACE** | Cable USB entre la tablet (puerto del CH343) y la Pi. Si está bien: `sudo systemctl restart ductobot-receptor` |
| La tablet dice **BOYA SIN SEÑAL** / el LED azul de la boya apagado | Boya apagada o con batería baja. Si se apaga y prende sola: revisar el **GND** de su regulador (ya pasó: era un GND flotante) |
| La distancia sube sola con la boya quieta | Se prendió moviéndose: apagarla y prenderla quieta |
| La distancia no coincide con el metro real | Es la odometría por acelerómetro: tiene error (ver `docs/pruebas/odometria.md`). Las fugas se ubican con ese metro |
| **Cámara sin señal** | GoPro apagada, sin batería o fuera de **GoPro App**. Esperar 10 s después de prenderla. Si no: `nmcli con up gopro` en la Pi |
| La pantalla se ilumina y se va apagando en tonos cafés, con líneas | Se movió el cableado de la pantalla: revisar los cables del bus y LED_A |
| El touch no atina | Mantener el reloj 3 s y recalibrar |
| La web dice **Sin conexión** | `check.sh`; si un contenedor está apagado: `cd ~/Proyecto_IOT/reto/rasp && docker compose up -d` |
| ductobot.dev no abre en la red de la escuela | La red bloquea el dominio. Abrirlo con datos móviles |
| ductobot.dev da error 530 / 1033 después de reiniciar la Pi | `sudo systemctl restart cloudflared` en la Pi |
| La cámara marca fugas donde no hay | **Detección OFF** en la tablet; las fugas reales se marcan con **Marcar fuga** |

Más detalle: [`README.md`](../README.md#problemas-comunes) del reto y los README de [`rasp/`](../rasp/README.md), [`esp32-s3/`](../esp32-s3/README.md) y [`esp32/`](../esp32/README.md).
