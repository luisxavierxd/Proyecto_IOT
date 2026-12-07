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

## Video de la demo

<!-- Pegar aquí el enlace al video (YouTube, Drive con acceso de lectura, etc.). Un video pesa mucho para el repo: mejor un enlace.
[![Video de la demo](fotos/demo_portada.jpg)](https://enlace-al-video)
-->

## Fotos

Los archivos van en [`fotos/`](fotos/). Cada foto se agrega a la tabla de su sección con una línea que diga qué se ve.

### El sistema

<!-- Ejemplo (quitar el comentario al agregar las fotos):
| | |
|---|---|
| ![Boya en el banco](fotos/boya_banco.jpg) | **Boya** dentro del banco de tubería, con la GoPro en su holder y la sonda TDS. |
| ![Tablet](fotos/tablet_estado.jpg) | **Tablet** ESP32-S3 en la pantalla Estado: brújula, distancia, TDS y estado de la Pi. |
| ![Handheld](fotos/handheld.jpg) | **Handheld**: Raspberry Pi 5, Coral, tablet y batería. |
-->

### Software

<!-- Ejemplo (quitar el comentario al agregar las fotos):
| | |
|---|---|
| ![Dashboard web](fotos/web_dashboard.png) | **Dashboard web**: video con las detecciones, tubería con las fugas por metro y perfil de TDS. |
| ![Reporte](fotos/web_reporte.png) | **Reporte** de una corrida, listo para imprimir a PDF. |
| ![Grafana](fotos/grafana.png) | **Grafana** sobre InfluxDB y MySQL. |
-->

### Expo Ingenierías

<!-- Ejemplo (quitar el comentario al agregar las fotos):
| | |
|---|---|
| ![Stand](fotos/expo_stand.jpg) | El stand de Ductobot en Expo Ingenierías. |
| ![Demo](fotos/expo_demo.jpg) | Demo frente a los jueces: la cámara detecta los hoyos del banco y cada fuga queda registrada con su metro. |
-->

### Esquemáticos

Ya están en el repo, junto al firmware de cada ESP32:

| | |
|---|---|
| [![Esquemático de la boya](../esp32/docs/esquematico_boya.png)](../esp32/docs/esquematico_boya.svg) | **Boya:** ESP32 DevKit, MPU6050 + QMC5883L por I2C, sonda TDS en GPIO34 y LED de enlace. |
| [![Esquemático de la tablet](../esp32-s3/docs/esquematico_pantalla.png)](../esp32-s3/docs/esquematico_pantalla.svg) | **Tablet:** ESP32-S3 N16R8 con el módulo SSD1963 de 5" (bus de 16 bits) y touch XPT2046. |

## Cómo agregar material

- **Nombres:** minúsculas, sin espacios ni acentos, con prefijo de sección: `boya_...`, `tablet_...`, `web_...`, `expo_...`.
- **Tamaño:** fotos en JPG de 1600 px de ancho como máximo (~300 KB cada una); presentaciones en PDF de menos de 20 MB. GitHub no muestra archivos de más de 100 MB y el repo se vuelve lento de clonar.
- **Privacidad:** el repo va a ser **público**. Antes de subir una foto, revisar que no salgan personas que no dieron permiso, matrículas, contraseñas (por ejemplo en una pantalla o una nota) ni datos de la red de la escuela. A las fotos del celular quitarles la ubicación GPS (en Windows: clic derecho → Propiedades → Detalles → «Quitar propiedades e información personal»).
- **Video:** no subirlo al repo; poner el enlace en [Video de la demo](#video-de-la-demo).
