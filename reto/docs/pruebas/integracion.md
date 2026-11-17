# PRU-5 · Prueba de integración de 1 h (soak)

**Objetivo:** que todo el sistema corra **1 hora sin fallas** con la boya recorriendo el banco, como en la Expo: sin reinicios, sin perder el enlace, sin líneas cortadas en el receptor y con la Pi fresca. Es el ensayo general.

## Antes

1. Baterías cargadas (si se corre junto con [`baterias.md`](baterias.md), anotar voltajes cada 15 min).
2. `check.sh` en la Pi: **Todo listo**.
3. Anotar la hora de inicio: `____`.

## Durante (1 h)

Hacer recorridos del banco uno tras otro, como en la Expo:

- **Nueva corrida** al inicio de cada recorrido.
- **Marcar fuga** en cada fuga del banco (y comprobar que aparece en la web con su metro y foto).
- Tocar **Detección** OFF y ON una vez.
- Cambiar entre las pantallas **Estado** y **Video** de vez en cuando.
- Abrir el **Reporte** de una corrida en la web.
- Tener ductobot.dev abierto en un celular con datos móviles.

Anotar cualquier cosa rara con la hora (la tablet se congeló, la boya perdió señal, video cortado, etc.).

## Después: revisar los logs

En la Pi (cambiar `HH:MM` por la hora de inicio):

```bash
INICIO="HH:MM"
# Reinicios de la S3 (cada arranque imprime "dashboard listo")
journalctl -u ductobot-receptor --since "$INICIO" | grep -c "dashboard listo"
# La S3 se desconectó del USB
journalctl -u ductobot-receptor --since "$INICIO" | grep -c "S3 desconectada"
# Arranques de la boya vistos por la tablet ("boya encontrada" aparece al arrancar la tablet y si cambia de boya)
journalctl -u ductobot-receptor --since "$INICIO" | grep -c "boya encontrada"
# Video: cortes de la GoPro
journalctl -u ductobot-video --since "$INICIO" | grep -c "no contesta"
# Bajones de voltaje y temperatura ahora
vcgencmd get_throttled; vcgencmd measure_temp
```

Y en MySQL (Adminer), con las corridas de la prueba:

```sql
-- Pérdidas y señal promedio, y huecos de seq (paquetes perdidos) por corrida
SELECT corrida, COUNT(*) AS muestras, AVG(perdidas_pct) AS perdidas, AVG(rssi_dbm) AS rssi,
       CAST(MAX(seq) AS SIGNED) - CAST(MIN(seq) AS SIGNED) + 1 - COUNT(*) AS huecos, SUM(boya_ok = 0) AS sin_boya
FROM telemetria WHERE ts >= UTC_TIMESTAMP() - INTERVAL 90 MINUTE GROUP BY corrida;
-- Temperatura máxima de la Pi
SELECT MAX(temp_cpu) FROM estado_pi WHERE ts >= UTC_TIMESTAMP() - INTERVAL 90 MINUTE;
```

Los "huecos" de `seq` cuentan doble si la boya se reinició (el `seq` vuelve a 1): si sale negativo o enorme, la boya se reinició.

## Resultados

Fecha: `________`   Inicio: `____`   Fin: `____`   Corridas: `________`

| Revisión | Resultado | Pasa si |
|---|---|---|
| Reinicios de la S3 | | 0 (además del arranque) |
| S3 desconectada | | 0 |
| Reinicios de la boya | | 0 |
| Pérdidas promedio | % | < 5 % |
| Muestras sin boya | | < 1 % |
| Cortes de video | | 0 con la GoPro con batería |
| `get_throttled` | | `0x0` |
| Temperatura máxima de la Pi | °C | < 75 °C |
| Fugas marcadas que aparecen en la web con metro y foto | de | todas |
| Reporte de una corrida abre y se guarda como PDF | | sí |
| ductobot.dev abre desde datos móviles | | sí |

**Pasa (1 h sin fallas):** sí / no

**Notas (todo lo raro con su hora):**
