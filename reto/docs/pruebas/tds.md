# PRU-1 · Prueba y calibración del sensor TDS

**Objetivo:** que el TDS de la boya tenga **error menor al 10 %** contra un medidor comercial en tres soluciones, y dejar calibrado `TDS_K`.

**Cómo mide hoy:** la sonda "TDS Meter v1.0" va al GPIO34 (ADC1). El firmware toma 15 lecturas, usa la mediana, y la convierte a ppm con la curva del fabricante, asumiendo agua a **25 °C** (no hay sensor de temperatura). Al final multiplica por `TDS_K` (en `reto/esp32/src/sensores.cpp`, hoy `1.0`).

## Material

- Medidor TDS comercial (pluma), calibrado.
- 3 vasos con 500 ml de agua: **agua destilada o de garrafón** (~0–50 ppm), **agua de la llave** (~150–400 ppm) y **agua con sal** (1 g de sal de mesa en 1 L ≈ 1000 ppm; diluir a ~900–1200 ppm).
- Termómetro (opcional, para anotar la temperatura).
- Boya conectada por USB a la laptop para ver su log.

## Pasos

1. Conectar la boya a la laptop y abrir el monitor serial a 115200. El log cada 2 s dice `tds=… ppm (… mV)`.
2. Para cada solución, en orden de menor a mayor:
   1. Enjuagar la sonda con agua destilada y secarla.
   2. Meter la sonda y el medidor comercial al mismo tiempo, sin tocar el fondo ni las paredes.
   3. Esperar 30 s a que se estabilice.
   4. Anotar **10 lecturas** seguidas del log (20 s) y la lectura del medidor comercial.
3. Calcular el promedio de la boya por solución y el error: `(boya − comercial) / comercial × 100`.

## Calibrar

Si el error es parecido en las tres soluciones (siempre de más o siempre de menos), corregirlo con `TDS_K`:

```
TDS_K = promedio(comercial / boya)   (usar las soluciones de llave y sal; la destilada da números muy chicos)
```

Cambiar `#define TDS_K` en `reto/esp32/src/sensores.cpp`, flashear la boya y repetir el paso 2 con una solución para confirmar.

Si el error cambia mucho de una solución a otra (por ejemplo bien en la llave y mal en la sal), anotarlo en las notas: la curva no es lineal y `TDS_K` solo no basta.

## Resultados

Corrida: `________`   Fecha: `________`   Temperatura del agua: `____ °C`   `TDS_K` usado: `____`

| Solución | Comercial (ppm) | Boya, 10 lecturas (ppm) | Promedio boya | mV | Error % |
|---|---|---|---|---|---|
| Destilada | | | | | |
| Llave | | | | | |
| Sal | | | | | |

**Repetibilidad:** desviación estándar de las 10 lecturas de cada solución: `____ / ____ / ____ ppm`

**`TDS_K` calibrado:** `____`   **Error después de calibrar:** `____ %`   **Pasa (< 10 %):** sí / no

**Notas:**
