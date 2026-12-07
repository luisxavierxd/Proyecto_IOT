# Datos reales de Ductobot

Lo que guardó la Raspberry Pi del 18 de octubre al 2 de diciembre de 2026 (Expo Ingenierías), sacado de su base MySQL el 6 de diciembre. Son las mismas tablas que describe el [diccionario de datos](../../rasp/mysql/DICCIONARIO_DE_DATOS.txt). Las horas (`ts`, `inicio`, `fin`) están en **UTC**: en el centro de México son 6 horas menos.

![Fugas detectadas por el filtro de hoyos dentro del tubo](mosaico_ia.jpg)

*La IA funcionando en la Expo: el filtro de hoyos encuentra la fuga dentro del tubo con la luz prendida (hoyo oscuro sobre la pared clara) y con la luz apagada (la fuga se ve brillante sobre fondo negro). El porcentaje es la confianza.*

## En números

| | |
|---|---|
| Corridas | 35 |
| Lecturas de telemetría de la boya | 58 437 (2 por segundo) |
| Lecturas del estado de la Pi | 112 864 (1 por segundo) |
| Fugas registradas | 215: 179 por cámara, 25 manuales y 11 por TDS |
| Fugas el día de la Expo | 152, casi todas en las dos corridas de la demo (`20261202-150452` y `20261202-154125`, 131 por cámara) |
| Eventos de botones | 33 |

## Archivos

| Archivo | Qué es |
|---|---|
| [`corridas.csv`](corridas.csv) | Una fila por corrida: inicio, fin, distancia, TDS promedio y máximo, muestras en alarma (vista `resumen_corridas`) |
| [`fugas.csv`](fugas.csv) | Cada fuga: hora, corrida, origen (`camara`, `tds`, `manual`), metro, confianza, TDS y nombre de su foto |
| [`eventos.csv`](eventos.csv) | Cada botón de la tablet: Marcar fuga, Detección, Nueva corrida |
| [`tds_por_metro.csv`](tds_por_metro.csv) | TDS promedio y máximo por metro de tubería en cada corrida (vista `tds_por_metro`) |
| [`telemetria.csv.gz`](telemetria.csv.gz) | Toda la telemetría de la boya: distancia, velocidad, rumbo, TDS, señal y pérdidas (comprimido, se abre con 7-Zip o Excel después de descomprimir) |
| [`estado_pi.csv.gz`](estado_pi.csv.gz) | Estado de la Pi cada segundo: temperatura, internet, Tailscale, GoPro, Coral, FPS y detecciones |
| [`mysql-ductobot.sql.gz`](mysql-ductobot.sql.gz) | Volcado completo de la base (`mysqldump`), para recrearla tal cual: `zcat mysql-ductobot.sql.gz \| mysql -u root -p` |
| [`fotos_ia/`](fotos_ia/) | 156 fotos de fugas detectadas **dentro del tubo** (29 de noviembre y 2 de diciembre), con la caja del detector dibujada |

## Cómo leerlos

- **Distancia:** sale de la odometría por acelerómetro, que acumula error y no se validó contra la cinta métrica. En las corridas largas de la Expo la boya estuvo casi todo el tiempo quieta frente a la cámara y aun así la distancia llega a cientos de metros: es deriva, no recorrido real. Las corridas con distancia 0 son pruebas con la boya apagada.
- **TDS:** sin calibrar contra un medidor comercial; sirve para comparar tramos, no como valor absoluto.
- **Fotos:** aquí solo están las que se tomaron dentro del tubo. La base registra 337 fotos en total; las demás (pruebas en el salón, techo, personas frente a la cámara) no se publican, así que algunos nombres de `fugas.csv` no tienen archivo en `fotos_ia/`.
- **Respaldo completo** (MySQL, InfluxDB y las 337 fotos): se guarda fuera del repo, con `rasp/respaldar.sh`.
