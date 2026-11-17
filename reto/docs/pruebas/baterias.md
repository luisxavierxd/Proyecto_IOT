# PRU-4 · Autonomía de baterías (handheld y boya)

**Objetivo:** saber cuánto dura cada batería con todo prendido, para planear la Expo (y anotarlo en el manual del operador).

**Límites:** la LiPo 3S del handheld no debe bajar de **10.5 V** (3.5 V por celda); abajo de ~9.6 V todo empieza a fallar y se puede dañar la batería. Si hay alarma de LiPo con buzzer, ponerla a 3.5 V por celda.

## Handheld (LiPo 3S)

Corre bien junto con la prueba de 1 h ([`integracion.md`](integracion.md)).

1. Cargar la LiPo completa (12.6 V). Anotar el voltaje y la hora.
2. Prender todo como en la Expo: Pi, tablet en la pantalla **Video** (es la que más consume: recibe video), GoPro mandando video, Coral conectado.
3. Cada 15 min anotar el voltaje de la LiPo (multímetro en el conector de balanceo o en la entrada del buck) y `vcgencmd get_throttled` en la Pi.
4. Parar al llegar a **10.5 V**. La autonomía es el tiempo hasta ahí.

| Hora | Minutos | Voltaje LiPo (V) | throttled | Notas |
|---|---|---|---|---|
| | 0 | | | |
| | 15 | | | |
| | 30 | | | |
| | 45 | | | |
| | 60 | | | |
| | 75 | | | |
| | 90 | | | |
| | 105 | | | |
| | 120 | | | |

**Autonomía del handheld hasta 10.5 V:** `____ min`

## Boya (batería de 2 celdas)

1. Cargarla completa (8.4 V). Prender la boya con la tablet recibiendo.
2. Cada 30 min anotar el voltaje de la batería y si el LED azul de enlace sigue prendido.
3. Parar cuando la batería llegue a **7.0 V** (3.5 V por celda) o cuando la boya se reinicie / pierda el enlace (en el log de la boya: `Brownout` o `seq` vuelve a 1).

| Hora | Minutos | Voltaje (V) | Enlace (LED azul) | Notas |
|---|---|---|---|---|
| | 0 | | | |
| | 30 | | | |
| | 60 | | | |
| | 90 | | | |
| | 120 | | | |

**Autonomía de la boya:** `____ min`

## GoPro

Con la cámara mandando video a la Pi, anotar cuánto dura la batería: `____ min`. (La transmisión por Wi-Fi gasta más que grabar.)

## Conclusión para la Expo

La Expo dura `____ h`. Baterías necesarias (con 30 % de margen): LiPo del handheld `____`, boya `____`, GoPro `____`. Pasar estos números a la sección 1 del [manual del operador](../MANUAL_OPERADOR.md).

**Notas:**
