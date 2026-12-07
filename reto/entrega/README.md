# Entrega de la materia: fotos y presentaciones

Material de la entrega final del reto **Ductobot** para la materia **TC1004B** y de su presentación en **Expo Ingenierías (Tec), miércoles 2 de diciembre de 2026**.

| | |
|---|---|
| Proyecto | Ductobot: inspección de tuberías con una boya sensorizada, tablet ESP32-S3 y Raspberry Pi 5 |
| Materia | TC1004B |
| Evento | Expo Ingenierías, 2 de diciembre de 2026 |
| Documentación técnica | [`../README.md`](../README.md) (sistema completo), [`../ROADMAP.md`](../ROADMAP.md) (plan y rúbrica), [`../docs/MANUAL_OPERADOR.md`](../docs/MANUAL_OPERADOR.md) |
| Demo del dashboard | https://luisxavierxd.github.io/Proyecto_IOT/ (datos simulados, siempre disponible) |
| Dashboard público | https://ductobot.dev (solo lectura; responde cuando la Pi está prendida) |

## Equipo

| Integrantes |
|---|
| Camila Ruiz Casas |
| Braulio Garcia Rayas |
| Fernando Gómez López |
| Ana Valentina Rentería Meza |
| Victor Manuel Corrales Flores |
| Luis Xavier García Pimentel Ascencio |

**Profesor:** Gonzalo Gutierrez Ramos

## Presentaciones

En [`presentaciones/`](presentaciones/), en PDF (se ven directo en GitHub). En el PDF las animaciones aparecen en su estado final.

| Presentación | Archivo | Para qué |
|---|---|---|
| **Presentación final** (15 láminas) | [PDF](presentaciones/ductobot_presentacion_final.pdf) | Entrega final de la materia: problema, sistema, detección de fugas, rúbrica, lecciones y equipo |
| Expo Ingenierías (10 láminas) | [PDF](presentaciones/ductobot_expo_ingenierias.pdf) | Para los jueces de Expo Ingenierías, 2 de diciembre de 2026 |
| Respaldo técnico (15 láminas) | [PDF](presentaciones/ductobot_respaldo_tecnico.pdf) | Detalle técnico por si hay preguntas: hardware, protocolos, bases, detectores, energía y rúbrica |
| Presentación intermedia | [PDF](<presentaciones/Presentación Intermedia-1.pdf>) | Avance del 21 de octubre de 2026 (Grupo 501) |
| Propuestas de proyectos | [PDF](<presentaciones/Propuestas de proyectos.pdf>) | Las ideas iniciales del Equipo 3, antes de elegir Ductobot |

## Video

[![La boya entrando al banco de tubería](fotos/banco_boya_entrando_portada.jpg)](fotos/banco_boya_entrando_2026-11-23.mp4)

La boya con la GoPro entrando al banco de tubería, 23 de noviembre de 2026 (clic para ver el video, 7 s).

## Datos reales y fotos de la IA

En [`datos/`](datos/README.md): lo que guardó la Raspberry Pi del 18 de octubre a la Expo (35 corridas, 58 437 lecturas de la boya y 215 fugas) en CSV y como volcado de MySQL, más 156 fotos de fugas que el detector encontró dentro del tubo.

[![Fugas detectadas por el filtro de hoyos dentro del tubo](datos/mosaico_ia.jpg)](datos/README.md)

## Fotos

Todas en [`fotos/`](fotos/), en orden de fecha dentro de cada sección.

### Construcción

| | |
|---|---|
| ![Electrónica de la boya en protoboard](fotos/boya_protoboard_2026-10-21.jpg) | **Boya, primera versión** (21 oct): ESP32 con la IMU y la brújula en protoboard, alimentada por dos celdas 18650 con su interruptor. |
| ![Tablet y Raspberry Pi en la mesa](fotos/tablet_y_pi_2026-10-21.jpg) | **Tablet y Raspberry Pi** (21 oct): la pantalla de 5" ya muestra el video de la GoPro; arriba, la Pi 5 con su adaptador Wi-Fi y los bucks de 5 V. Esta versión todavía tenía los botones Luz y Detener. |
| ![Banco de tubería con sus soportes](fotos/banco_tuberia_2026-11-02.jpg) | **Banco de pruebas** (2 nov): el tubo, sus tapas y los soportes impresos en 3D con abrazaderas. |
| ![Caja de la tablet con el logo de Ductobot](fotos/tablet_caja_2026-11-30.jpg) | **Caja de la tablet** (30 nov): la pantalla montada en la caja con el logo del manual de marca. |

### Software

| | |
|---|---|
| ![Dashboard web en modo demo](fotos/web_demo_pages.jpg) | **Dashboard web**, [demo en GitHub Pages](https://luisxavierxd.github.io/Proyecto_IOT/): video con la detección, fugas con su foto y su metro, tubería con el TDS por tramo, brújula y alertas. |

### Expo Ingenierías, 2 de diciembre de 2026

| | |
|---|---|
| ![El equipo en el stand de Ductobot](fotos/expo_equipo_stand_2026-12-02.jpg) | **El equipo en el stand**, con el banco de tubería y la caja de la tablet. |
| ![Equipos en el escenario de Expo Ingenierías](fotos/expo_escenario_2026-12-02.jpg) | **En el escenario** de Expo Ingenierías 2026. |

### Esquemáticos

Ya están en el repo, junto al firmware de cada ESP32:

| | |
|---|---|
| [![Esquemático de la boya](../esp32/docs/esquematico_boya.png)](../esp32/docs/esquematico_boya.svg) | **Boya:** ESP32 DevKit, MPU6050 + QMC5883L por I2C, sonda TDS en GPIO34 y LED de enlace. |
| [![Esquemático de la tablet](../esp32-s3/docs/esquematico_pantalla.png)](../esp32-s3/docs/esquematico_pantalla.svg) | **Tablet:** ESP32-S3 N16R8 con el módulo SSD1963 de 5" (bus de 16 bits) y touch XPT2046. |

## Cómo agregar material

- **Nombres:** minúsculas, sin espacios ni acentos, con prefijo de sección: `boya_...`, `tablet_...`, `web_...`, `expo_...`.
- **Tamaño:** fotos en JPG de 1600 px de ancho como máximo (~300 KB cada una); presentaciones en PDF de menos de 20 MB. GitHub no muestra archivos de más de 100 MB y el repo se vuelve lento de clonar.
- **Privacidad:** el repo es **público**. Antes de subir una foto, revisar que no salgan personas que no dieron permiso, matrículas, contraseñas (por ejemplo en una pantalla o una nota) ni datos de la red de la escuela. A las fotos del celular quitarles la ubicación GPS (en Windows: clic derecho → Propiedades → Detalles → «Quitar propiedades e información personal»).
- **Video:** clips cortos (menos de 10 MB) pueden ir en `fotos/` con una portada en JPG, como el del banco; uno largo, mejor como enlace (YouTube o Drive).
