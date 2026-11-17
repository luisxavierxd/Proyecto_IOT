# PRU-3 · Prueba del acelerómetro y de la odometría en el banco

**Objetivo:** medir el error de la distancia que calcula la boya contra las marcas del banco. Criterio de FW-2: **error menor al 15 %** de punta a punta.

**Cómo mide hoy:** integra la aceleración hacia el frente (eje X de la IMU) sin la gravedad: aceleración → velocidad → distancia. Para que el error no crezca sin fin: cuando la boya está **quieta** (aceleración y giro pequeños por 0.4 s) la velocidad se pone en 0 y no suma distancia, y la velocidad se frena poco a poco. El sesgo del giroscopio se mide el primer segundo después de prender: **prender la boya quieta**.

Integrar aceleración tiene mucho error con movimientos lentos y suaves como los de una boya flotando: es normal que esta prueba no pase a la primera. Por eso también se mide la velocidad real, para el plan B.

## Material

- Banco con marcas cada 0.5 m (o cinta métrica junto al tubo), y marcas en 1, 3 y 5 m.
- Cronómetro (el del celular).
- La web abierta en la corrida actual, o el monitor serial de la boya.

## Pasos

1. Prender la boya quieta. Ver en el log `quieta=1` y `dist=0.00`.
2. Ponerla en la marca 0, quieta. En la tablet, **Nueva corrida** (mantener 1 s): la distancia queda en 0.
3. Soltarla y **cronometrar** cuánto tarda en llegar a la marca de 1 m (o 3 o 5 m). Detenerla con la mano en la marca, suave, y dejarla quieta 2 s.
4. Anotar la distancia de la boya, el tiempo y la distancia real.
5. Repetir **5 veces** cada distancia (1, 3 y 5 m).
6. **Quieta 1 min:** dejarla flotando quieta en el tubo 1 minuto y anotar cuánto sube la distancia (drift).

## Resultados

Corrida(s): `________`   Fecha: `________`

| Recorrido | Real (m) | Boya (m) | Tiempo (s) | Error % | Velocidad real (m/s) |
|---|---|---|---|---|---|
| 1 m · 1 | 1 | | | | |
| 1 m · 2 | 1 | | | | |
| 1 m · 3 | 1 | | | | |
| 1 m · 4 | 1 | | | | |
| 1 m · 5 | 1 | | | | |
| 3 m · 1 | 3 | | | | |
| 3 m · 2 | 3 | | | | |
| 3 m · 3 | 3 | | | | |
| 3 m · 4 | 3 | | | | |
| 3 m · 5 | 3 | | | | |
| 5 m · 1 | 5 | | | | |
| 5 m · 2 | 5 | | | | |
| 5 m · 3 | 5 | | | | |
| 5 m · 4 | 5 | | | | |
| 5 m · 5 | 5 | | | | |

**Error promedio:** 1 m `____ %` · 3 m `____ %` · 5 m `____ %`   **Drift quieta 1 min:** `____ m`

**Pasa (< 15 % de punta a punta):** sí / no

## Si no pasa: plan B

Si el error es grande pero la **velocidad real** es parecida entre recorridos (la corriente del banco empuja siempre igual), la distancia se puede calcular como `velocidad calibrada × tiempo en movimiento`. Anotar aquí la velocidad promedio medida: `____ m/s`, y abrir un issue para cambiar el cálculo en `reto/esp32/src/sensores.cpp`.

**Notas:**
