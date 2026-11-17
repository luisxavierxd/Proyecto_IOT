# PRU-2 · Prueba del magnetómetro / brújula dentro del tubo

**Objetivo:** error de rumbo **menor a ±10°** con la boya en el banco, y saber cuánto lo afecta el tubo.

**Cómo mide hoy:** QMC5883L con calibración de *hard iron* (offset por imanes y metal fijos a la boya), guardada en la memoria de la boya, y rumbo compensado por la inclinación con el acelerómetro. Sobre la mesa, quieta, el rumbo varía unos ±8° (medido el 2026-11-17).

## Material

- Celular con app de brújula (o una brújula de verdad).
- Boya armada como va en la prueba (batería, GoPro y luz en su lugar: todos mueven la brújula).
- Monitor serial de la boya o la web en la pantalla Estado.

## Pasos

1. **Calibrar fuera del tubo:** lejos de metal (al menos 1 m de mesas metálicas, laptops y bocinas), después de prender la boya, girarla **una vuelta completa, despacio y plana** (y si se puede, otra de cabeza). En cuanto abarca la vuelta, la boya recalcula su offset y lo guarda (cada 30 s); la primera vez el log dice `mag: calibrado off=…`. Si cambió algo de la boya (batería, GoPro, luz), repetir este paso: la calibración vieja se reemplaza sola.
2. **Referencia:** con el celular, marcar en el piso o en el banco las direcciones **N, E, S y O** (o usar la dirección del tubo como referencia y medir su rumbo con el celular).
3. **Fuera del tubo, quieta:** poner la boya apuntando a cada dirección, esperar 5 s y anotar el rumbo de la boya (5 lecturas).
4. **Dentro del tubo, flotando quieta:** repetir con la boya en el tubo, apuntando en la dirección del tubo (y al revés, si se puede).
5. **Flotando en movimiento:** dejarla avanzar con el agua y anotar cuánto varía el rumbo (mínimo y máximo) en un tramo recto.
6. Si el tubo es **metálico**, comparar 3 y 4: la diferencia es lo que distorsiona el tubo.

## Resultados

Corrida: `________`   Fecha: `________`   Tubo: material `________`, diámetro `____`

| Prueba | Real (°) | Boya, 5 lecturas (°) | Promedio | Error (°) |
|---|---|---|---|---|
| Fuera, N (0°) | 0 | | | |
| Fuera, E (90°) | 90 | | | |
| Fuera, S (180°) | 180 | | | |
| Fuera, O (270°) | 270 | | | |
| Dentro, dirección del tubo | | | | |
| Dentro, al revés | | | | |

**En movimiento:** rumbo mínimo `____°`, máximo `____°` en un tramo recto.

**Error máximo:** `____°`   **Pasa (< ±10°):** sí / no

**Si no pasa:** si el error es parecido en todas las direcciones, falta la declinación (`DECLINACION_DEG` en `sensores.cpp`); si cambia según la dirección, falta calibrar o algo magnético se movió en la boya; si el rumbo gira al revés que el celular, poner `RUMBO_INVERTIDO 1`.

**Notas:**
