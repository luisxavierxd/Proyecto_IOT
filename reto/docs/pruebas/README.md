# Pruebas de banco

Procedimientos para validar Ductobot en el banco de tubería antes de la Expo. Cada prueba tiene su hoja con los pasos y una tabla para anotar resultados. Al terminar una prueba: llenar su tabla, hacer commit y cerrar su issue con el resultado.

| Prueba | Issue | Hoja | Necesita | Tiempo |
|---|---|---|---|---|
| TDS | [PRU-1 #24](https://github.com/luisxavierxd/Proyecto_IOT/issues/24) | [`tds.md`](tds.md) | 3 soluciones de sal, medidor TDS comercial, laptop por USB a la boya | 45 min |
| Brújula | [PRU-2 #25](https://github.com/luisxavierxd/Proyecto_IOT/issues/25) | [`brujula.md`](brujula.md) | banco, celular con brújula | 30 min |
| Odometría | [PRU-3 #26](https://github.com/luisxavierxd/Proyecto_IOT/issues/26) | [`odometria.md`](odometria.md) | banco con marcas cada 0.5 m, cinta métrica | 1 h |
| Baterías | [PRU-4 #27](https://github.com/luisxavierxd/Proyecto_IOT/issues/27) | [`baterias.md`](baterias.md) | multímetro, baterías cargadas | 3–4 h (casi todo es esperar) |
| Integración 1 h | [PRU-5 #28](https://github.com/luisxavierxd/Proyecto_IOT/issues/28) | [`integracion.md`](integracion.md) | todo armado | 1.5 h |

**Orden recomendado:** TDS y brújula primero (no dependen de nada), luego odometría, y al final la de 1 h, que es el ensayo de la Expo. La de baterías puede correr al mismo tiempo que la de 1 h.

**Antes de cada prueba:**

1. `~/Proyecto_IOT/reto/rasp/check.sh` en la Pi: tiene que decir **Todo listo**.
2. En la tablet, **Nueva corrida** (mantener 1 s) para que la prueba quede como su propia corrida.
3. Anotar el nombre de la corrida (aparece arriba en la web) en la hoja de la prueba.

**De dónde salen los datos:**

- **Web → Reporte → CSV de telemetría**: una fila cada 0.5 s con distancia, velocidad, rumbo, TDS, señal y pérdidas. Se abre en Excel.
- **Log de la boya** por USB (`pio device monitor -b 115200` en `reto/esp32`, o el monitor serial de Arduino): cada 2 s imprime `dist`, `rumbo`, `tds` con sus mV, la aceleración y `quieta=1/0`. Ojo: abrir el monitor serial **reinicia la boya**.
- **MySQL** (Adminer en `http://<pi>:8081`): tablas `telemetria`, `fugas`, `eventos`, filtrando por `corrida`.
