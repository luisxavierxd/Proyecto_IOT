# Roadmap Ductobot · Expo Ingenierías 2026

**Meta:** presentar Ductobot en **Expo Ingenierías (Tec), miércoles 2 de diciembre de 2026**: una boya que recorre una tubería midiendo sólidos disueltos (TDS), rumbo y distancia, con video de la GoPro, fugas registradas por metro, la tablet ESP32-S3 como control y la Raspberry Pi 5 guardando todo y publicándolo en la web.

**Seguimiento en GitHub:** [Project con tablero y línea de tiempo](https://github.com/users/luisxavierxd/projects/5) · [Issues](https://github.com/luisxavierxd/Proyecto_IOT/issues) · [Milestones](https://github.com/luisxavierxd/Proyecto_IOT/milestones). Este archivo es el plan; el Project y los issues se actualizan a partir de él.

**Cómo se trabaja:** los issues se atienden de uno en uno, con commits que dicen qué issue resuelven y sin coautoría en commits ni PR. Al cerrar un issue se comenta en qué commit quedó resuelto.

**Inicio:** semana del 28 de septiembre de 2026. Lo que ya está hecho se registró de forma retroactiva, con las fechas de sus commits.

## Cierre: Expo Ingenierías, 2 de diciembre de 2026

Ductobot se presentó en la Expo con el sistema completo: boya con sensores reales por ESP-NOW, tablet ESP32-S3 con video, Raspberry Pi con InfluxDB, MySQL, Grafana y dashboard web, y la versión pública de solo lectura en https://ductobot.dev. Fotos, presentaciones y video de la entrega están en [`entrega/`](entrega/README.md).

Lo que cambió en la última semana respecto al plan:

- **Detector por cámara (IA-4):** el 29 de noviembre se vio que el YOLOv8 entrenado con el dataset público no reconoce los hoyos del banco. Para la demo se hizo un **filtro de hoyos con OpenCV** sin entrenamiento (`DETECTOR=filtro`): un evento por fuga cuando aparece, seguimiento entre cuadros, compensación del movimiento de la cámara para no volver a contar la misma fuga y modo de luz apagada (fuga clara sobre fondo negro). El YOLOv8 queda como el detector de campo. Commits 272d300, 2efb760, c134d96, 4c759c7, 30a8a6a, 2affb91, acd7182, dc49289, d8c67bd, f1d51d9, 6571938 y caa95c3.
- **Web:** las cajas de detección se dibujan encima del video en el navegador (f1d51d9) y se quitó el aviso grande de InfluxDB sin conexión (3c2f3fb).

Con la entrega se cerraron todos los issues del Project. Los límites que quedan del prototipo (odometría sin validar contra la cinta, TDS sin calibrar contra un medidor comercial, YOLOv8 que no reconoce los hoyos del banco) están documentados en el [README del reto](README.md#qué-es-real-y-qué-es-simulado-en-la-versión-final).

---

## Regla que gobierna el plan

> **La Expo no se mueve.** La ruta crítica es la que lleva a una demo completa en el banco: boya física (MEC-2) y banco (MEC-1) → odometría validada (FW-2, PRU-3) → prueba de 1 h (PRU-5) → presentación y video (DOC-3). El detector de fugas por cámara (IA-1 a IA-4) entra solo si está validado antes del 30 de noviembre; si no, la demo marca las fugas desde la tablet, que ya funciona (FW-4).

## Calendario

| Gate | Fecha | Criterio | Issues | Hechos |
|---|---|---|---|---|
| **G0 · Prácticas y arranque** | 2026-10-16 | Práctica 1 entregada; idea del reto (inspección de tuberías) y equipo definidos. | 2 | 2 |
| **G1 · Tablet y servidor** | 2026-10-19 | Tablet S3 con dashboard LVGL, Pi con receptor, InfluxDB, MySQL y Grafana, web en Tailscale y video de la GoPro con registro de fugas, todo con datos simulados. | 4 | 4 |
| **G2 · Boya y enlace** | 2026-11-01 | La boya manda datos reales de sus sensores por ESP-NOW, la tablet los recibe sin simulación, el video se ve en la tablet y el sistema está documentado (esquemáticos, diccionario de datos). | 8 | 8 |
| **G3 · Integración y publicación** | 2026-11-15 | Práctica 2 entregada, dashboard público de solo lectura en ductobot.dev, versión móvil, identidad de marca en tablet y web, y holder de la cámara diseñado. | 7 | 7 |
| **G4 · Banco y pruebas** | 2026-11-25 | Banco de tubería y boya física armados; sensores, odometría y enlace validados en el banco; alimentación del handheld resuelta; detector de fugas corriendo si llega a tiempo. | 19 | 19 |
| **G5 · Expo Ingenierías** | 2026-12-02 | Expo Ingenierías (miércoles 2 de diciembre de 2026): prueba de 1 h sin fallas, handheld cerrado, manual del operador, presentación y video demo listos. | 7 | 7 |

```mermaid
gantt
    dateFormat  YYYY-MM-DD
    title Ductobot hacia Expo Ingenierías (2 dic 2026)
    axisFormat  %d-%b
    todayMarker stroke-width:3px,stroke:#0092D4
    section G0  Prácticas y arranque
    DOC-2 Revisar requisitos del curso y entregables de… : done, doc_2, 2026-09-28, 2026-11-17
    ENT-1 Práctica 1 dos ESP32 y la Raspberry Pi con Bl… : done, ent_1, 2026-10-05, 2026-10-16
    section G1  Tablet y servidor
    PI-0 Servidor en la Pi receptor, InfluxDB, MySQL, G… : done, crit, pi_0, 2026-10-12, 2026-10-18
    FW-0 Tablet S3 pantalla SSD1963, touch y dashboard… : done, crit, fw_0, 2026-10-12, 2026-10-19
    WEB-0 Dashboard web en la Pi con video y fugas, pub… : done, web_0, 2026-10-17, 2026-10-18
    IA-0 Video de la GoPro HERO4 en la Pi y registro de… : done, ia_0, 2026-10-17, 2026-10-18
    section G2  Boya y enlace
    DOC-4 Documentación del sistema diagramas, flujo de… : done, doc_4, 2026-10-18, 2026-10-21
    FW-3 S3 recibir la boya por ESP-NOW y quitar la sim… : done, crit, fw_3, 2026-10-19, 2026-10-20
    FW-6 Video en la pantalla de la tablet (ventana 480… : done, fw_6, 2026-10-19, 2026-10-20
    FW-1 Firmware de la boya sensores y envío por ESP-N… : done, crit, fw_1, 2026-10-19, 2026-10-21
    ELE-3 Electrónica de la boya ESP32 + magnetómetro +… : done, crit, ele_3, 2026-10-19, 2026-11-17
    FW-4 Reflashear la S3 con Marcar fuga y contador de… : done, fw_4, 2026-10-20, 2026-11-13
    WEB-1 Modo demo del dashboard en una laptop sin la… : done, web_1, 2026-10-27, 2026-10-29
    PI-6 Adaptador Wi-Fi de la GoPro TP-Link Archer TX1… : done, pi_6, 2026-10-27, 2026-11-13
    section G3  Integración y publicación
    ENT-2 Práctica 2 sensores de la boya por MQTT a Mos… : done, ent_2, 2026-11-02, 2026-11-06
    WEB-2 Mejoras en el front del dashboard : done, web_2, 2026-11-03, 2026-11-11
    MEC-4 CAD holder de la cámara GoPro HERO4 : done, mec_4, 2026-11-04, 2026-11-11
    FW-7 Tablet con el manual de marca colores, letra O… : done, fw_7, 2026-11-10, 2026-11-11
    WEB-3 Versión pública de solo lectura en ductobot.d… : done, web_3, 2026-11-10, 2026-11-13
    PI-3 Seguridad y acceso token de solo lectura y SSH… : done, pi_3, 2026-11-10, 2026-11-21
    WEB-4 Versión móvil del dashboard : done, web_4, 2026-11-11, 2026-11-11
    section G4  Banco y pruebas
    MEC-2 Diseño físico de la boya (el vehículo que rec… : done, crit, mec_2, 2026-11-04, 2026-11-20
    IA-3 Correr el detector en la Pi (Coral en Ubuntu 2… : done, ia_3, 2026-11-09, 2026-11-17
    MEC-1 Diseño físico del banco de pruebas (tubería) : done, crit, mec_1, 2026-11-09, 2026-11-17
    ELE-5 Boya no arranca con batería (brownout y GND f… : done, ele_5, 2026-11-13, 2026-11-17
    FW-8 LED de enlace en la boya y la tablet sigue a l… : done, fw_8, 2026-11-17, 2026-11-17
    FW-9 Tablet apagar el LED RGB de la DevKit (GPIO48… : done, fw_9, 2026-11-17, 2026-11-17
    ELE-1 Alimentación del handheld buck propio para la… : done, crit, ele_1, 2026-11-17, 2026-11-17
    ELE-2 Pasar la tablet de protoboard a placa soldada : done, ele_2, 2026-11-18, 2026-11-17
    ELE-4 Luz para la cámara de la boya controlada desd… : done, ele_4, 2026-11-18, 2026-11-17
    FW-5 Botones de la tablet Detección y Luz : done, fw_5, 2026-11-18, 2026-11-17
    PI-1 Iniciar y terminar corridas desde la tablet : done, pi_1, 2026-11-18, 2026-11-17
    PI-5 Script de revisión de la Pi (check) : done, pi_5, 2026-11-18, 2026-11-17
    PRU-1 Prueba y calibración del sensor TDS : done, pru_1, 2026-11-18, 2026-11-21
    FW-2 Odometría distancia recorrida con acelerómetro… : done, crit, fw_2, 2026-11-18, 2026-11-24
    PRU-2 Prueba del magnetómetro / brújula dentro del… : done, pru_2, 2026-11-20, 2026-11-24
    PRU-3 Prueba del acelerómetro y de la odometría en… : done, crit, pru_3, 2026-11-20, 2026-11-25
    IA-1 Dataset de fugas capturar y etiquetar imágenes : done, ia_1, 2026-11-20, 2026-11-25
    IA-2 Entrenar el detector de fugas y compilarlo par… : done, ia_2, 2026-11-23, 2026-11-11
    PI-4 Respaldos de MySQL e InfluxDB : done, pi_4, 2026-11-23, 2026-11-17
    section G5  Expo Ingenierías
    MEC-3 Diseño del handheld carcasa de la Pi + pantal… : done, mec_3, 2026-11-17, 2026-11-27
    PI-2 Reporte de inspección por corrida (PDF/CSV) : done, pi_2, 2026-11-23, 2026-11-17
    PRU-4 Autonomía de baterías (handheld y boya) : done, pru_4, 2026-11-24, 2026-11-27
    DOC-1 Manual del operador de Ductobot : done, doc_1, 2026-11-25, 2026-11-30
    PRU-5 Prueba de integración de 1 h (soak) : done, crit, pru_5, 2026-11-26, 2026-11-28
    IA-4 Validar las fugas por cámara y evitar falsos p… : done, ia_4, 2026-11-27, 2026-11-30
    DOC-3 Presentación y video demo del reto : done, crit, doc_3, 2026-11-27, 2026-12-01
    section Evento
    Expo Ingenierías : crit, milestone, expo, 2026-12-02, 0d
```

En el Project, la vista de línea de tiempo usa los campos **Inicio** y **Fin** de cada issue.

## Issues por gate

### G0 · Prácticas y arranque · 2026-10-16

Gate G0: Práctica 1 entregada; idea del reto (inspección de tuberías) y equipo definidos.

| ID | Issue | Inicio → Fin | Pred. | Estado | Notas |
|---|---|---|---|---|---|
| DOC-2 | [#39](https://github.com/luisxavierxd/Proyecto_IOT/issues/39) Revisar requisitos del curso y entregables del reto | 2026-09-28 → 2026-11-17 | — | ✅ hecho |  |
| ENT-1 | [#41](https://github.com/luisxavierxd/Proyecto_IOT/issues/41) Práctica 1: dos ESP32 y la Raspberry Pi con Blynk | 2026-10-05 → 2026-10-16 | — | ✅ hecho | commits 90891af, 72e453f, 3d1b836, 9769018 |

### G1 · Tablet y servidor · 2026-10-19

Gate G1: Tablet S3 con dashboard LVGL, Pi con receptor, InfluxDB, MySQL y Grafana, web en Tailscale y video de la GoPro con registro de fugas, todo con datos simulados.

| ID | Issue | Inicio → Fin | Pred. | Estado | Notas |
|---|---|---|---|---|---|
| PI-0 | [#7](https://github.com/luisxavierxd/Proyecto_IOT/issues/7) Servidor en la Pi: receptor, InfluxDB, MySQL, Grafana | 2026-10-12 → 2026-10-18 | — | ✅ hecho | 🔴 ruta crítica · commits ca54d4d, 47d2946 |
| FW-0 | [#8](https://github.com/luisxavierxd/Proyecto_IOT/issues/8) Tablet S3: pantalla SSD1963, touch y dashboard LVGL | 2026-10-12 → 2026-10-19 | — | ✅ hecho | 🔴 ruta crítica · commits ca54d4d, 0890481, 428f66f, e62b9e3 |
| WEB-0 | [#9](https://github.com/luisxavierxd/Proyecto_IOT/issues/9) Dashboard web en la Pi con video y fugas, publicado en Tailscale | 2026-10-17 → 2026-10-18 | [#7](https://github.com/luisxavierxd/Proyecto_IOT/issues/7) | ✅ hecho | commits 558281a, 7563b4a, bbb79b1 |
| IA-0 | [#10](https://github.com/luisxavierxd/Proyecto_IOT/issues/10) Video de la GoPro HERO4 en la Pi y registro de fugas | 2026-10-17 → 2026-10-18 | [#7](https://github.com/luisxavierxd/Proyecto_IOT/issues/7) | ✅ hecho | commits 8728976, c0dbd18, 6b29313, ea3822e, 93396fb, 17666fe, 145689a |

### G2 · Boya y enlace · 2026-11-01

Gate G2: La boya manda datos reales de sus sensores por ESP-NOW, la tablet los recibe sin simulación, el video se ve en la tablet y el sistema está documentado (esquemáticos, diccionario de datos).

| ID | Issue | Inicio → Fin | Pred. | Estado | Notas |
|---|---|---|---|---|---|
| DOC-4 | [#42](https://github.com/luisxavierxd/Proyecto_IOT/issues/42) Documentación del sistema: diagramas, flujo de datos y diccionario de MySQL | 2026-10-18 → 2026-10-21 | — | ✅ hecho | commits d17c50c, 79edef6, f9cc072, 4eb2899 |
| FW-3 | [#20](https://github.com/luisxavierxd/Proyecto_IOT/issues/20) S3: recibir la boya por ESP-NOW y quitar la simulación | 2026-10-19 → 2026-10-20 | [#18](https://github.com/luisxavierxd/Proyecto_IOT/issues/18) | ✅ hecho | 🔴 ruta crítica · commits 51f650c, 11f76a0 |
| FW-6 | [#23](https://github.com/luisxavierxd/Proyecto_IOT/issues/23) Video en la pantalla de la tablet (ventana 480×270) | 2026-10-19 → 2026-10-20 | [#10](https://github.com/luisxavierxd/Proyecto_IOT/issues/10), [#8](https://github.com/luisxavierxd/Proyecto_IOT/issues/8) | ✅ hecho | commits 8157500 |
| FW-1 | [#18](https://github.com/luisxavierxd/Proyecto_IOT/issues/18) Firmware de la boya: sensores y envío por ESP-NOW a la tablet | 2026-10-19 → 2026-10-21 | [#16](https://github.com/luisxavierxd/Proyecto_IOT/issues/16) | ✅ hecho | 🔴 ruta crítica · commits 51f650c, 36f4bcd, f9cc072 |
| ELE-3 | [#16](https://github.com/luisxavierxd/Proyecto_IOT/issues/16) Electrónica de la boya: ESP32 + magnetómetro + acelerómetro + TDS + batería | 2026-10-19 → 2026-11-17 | — | ✅ hecho | 🔴 ruta crítica · commits 36f4bcd, 9e6bf6f, ac0b932 |
| FW-4 | [#21](https://github.com/luisxavierxd/Proyecto_IOT/issues/21) Reflashear la S3 con Marcar fuga y contador de fugas | 2026-10-20 → 2026-11-13 | [#8](https://github.com/luisxavierxd/Proyecto_IOT/issues/8), [#10](https://github.com/luisxavierxd/Proyecto_IOT/issues/10) | ✅ hecho | commits 7563b4a |
| WEB-1 | [#43](https://github.com/luisxavierxd/Proyecto_IOT/issues/43) Modo demo del dashboard en una laptop sin la Pi | 2026-10-27 → 2026-10-29 | [#9](https://github.com/luisxavierxd/Proyecto_IOT/issues/9) | ✅ hecho | commits bb20de7 |
| PI-6 | [#44](https://github.com/luisxavierxd/Proyecto_IOT/issues/44) Adaptador Wi-Fi de la GoPro: TP-Link Archer TX1U Nano (AIC8800) | 2026-10-27 → 2026-11-13 | [#10](https://github.com/luisxavierxd/Proyecto_IOT/issues/10) | ✅ hecho | commits 77cc462 |

### G3 · Integración y publicación · 2026-11-15

Gate G3: Práctica 2 entregada, dashboard público de solo lectura en ductobot.dev, versión móvil, identidad de marca en tablet y web, y holder de la cámara diseñado.

| ID | Issue | Inicio → Fin | Pred. | Estado | Notas |
|---|---|---|---|---|---|
| ENT-2 | [#45](https://github.com/luisxavierxd/Proyecto_IOT/issues/45) Práctica 2: sensores de la boya por MQTT a Mosquitto en la Pi | 2026-11-02 → 2026-11-06 | [#16](https://github.com/luisxavierxd/Proyecto_IOT/issues/16) | ✅ hecho | commits 2bc25e5 |
| WEB-2 | [#46](https://github.com/luisxavierxd/Proyecto_IOT/issues/46) Mejoras en el front del dashboard | 2026-11-03 → 2026-11-11 | [#9](https://github.com/luisxavierxd/Proyecto_IOT/issues/9) | ✅ hecho | commits 7c1eebb, 524e3cb |
| MEC-4 | [#48](https://github.com/luisxavierxd/Proyecto_IOT/issues/48) CAD: holder de la cámara GoPro HERO4 | 2026-11-04 → 2026-11-11 | — | ✅ hecho | commits 8487b27 |
| FW-7 | [#47](https://github.com/luisxavierxd/Proyecto_IOT/issues/47) Tablet con el manual de marca: colores, letra Open Sans y logo | 2026-11-10 → 2026-11-11 | [#8](https://github.com/luisxavierxd/Proyecto_IOT/issues/8) | ✅ hecho | commits 9a5a5df |
| WEB-3 | [#49](https://github.com/luisxavierxd/Proyecto_IOT/issues/49) Versión pública de solo lectura en ductobot.dev (Cloudflare Tunnel) | 2026-11-10 → 2026-11-13 | [#9](https://github.com/luisxavierxd/Proyecto_IOT/issues/9) | ✅ hecho | commits 82b88ce, e827b5a, 3ab3fcd |
| PI-3 | [#35](https://github.com/luisxavierxd/Proyecto_IOT/issues/35) Seguridad y acceso: token de solo lectura y SSH del equipo | 2026-11-10 → 2026-11-21 | [#49](https://github.com/luisxavierxd/Proyecto_IOT/issues/49) | ✅ hecho |  |
| WEB-4 | [#50](https://github.com/luisxavierxd/Proyecto_IOT/issues/50) Versión móvil del dashboard | 2026-11-11 → 2026-11-11 | [#9](https://github.com/luisxavierxd/Proyecto_IOT/issues/9) | ✅ hecho | commits 255a2ae |

### G4 · Banco y pruebas · 2026-11-25

Gate G4: Banco de tubería y boya física armados; sensores, odometría y enlace validados en el banco; alimentación del handheld resuelta; detector de fugas corriendo si llega a tiempo.

| ID | Issue | Inicio → Fin | Pred. | Estado | Notas |
|---|---|---|---|---|---|
| MEC-2 | [#12](https://github.com/luisxavierxd/Proyecto_IOT/issues/12) Diseño físico de la boya (el vehículo que recorre el tubo) | 2026-11-04 → 2026-11-20 | [#16](https://github.com/luisxavierxd/Proyecto_IOT/issues/16), [#48](https://github.com/luisxavierxd/Proyecto_IOT/issues/48) | ✅ hecho | 🔴 ruta crítica |
| IA-3 | [#31](https://github.com/luisxavierxd/Proyecto_IOT/issues/31) Correr el detector en la Pi (Coral en Ubuntu 24.04) | 2026-11-09 → 2026-11-17 | [#30](https://github.com/luisxavierxd/Proyecto_IOT/issues/30) | ✅ hecho | commits 3a39efc, 3260bbf |
| MEC-1 | [#11](https://github.com/luisxavierxd/Proyecto_IOT/issues/11) Diseño físico del banco de pruebas (tubería) | 2026-11-09 → 2026-11-17 | — | ✅ hecho | 🔴 ruta crítica |
| ELE-5 | [#51](https://github.com/luisxavierxd/Proyecto_IOT/issues/51) Boya: no arranca con batería (brownout y GND flotante) | 2026-11-13 → 2026-11-17 | [#16](https://github.com/luisxavierxd/Proyecto_IOT/issues/16) | ✅ hecho | commits ac0b932 |
| FW-8 | [#52](https://github.com/luisxavierxd/Proyecto_IOT/issues/52) LED de enlace en la boya y la tablet sigue a la boya aunque cambie de placa | 2026-11-17 → 2026-11-17 | [#20](https://github.com/luisxavierxd/Proyecto_IOT/issues/20) | ✅ hecho | commits ac0b932 |
| FW-9 | [#53](https://github.com/luisxavierxd/Proyecto_IOT/issues/53) Tablet: apagar el LED RGB de la DevKit (GPIO48 compartido con RD) | 2026-11-17 → 2026-11-17 | [#8](https://github.com/luisxavierxd/Proyecto_IOT/issues/8) | ✅ hecho | commits 1dc1397 |
| ELE-1 | [#14](https://github.com/luisxavierxd/Proyecto_IOT/issues/14) Alimentación del handheld: buck propio para la Pi y monitor de la LiPo | 2026-11-17 → 2026-11-17 | — | ✅ hecho | 🔴 ruta crítica |
| ELE-2 | [#15](https://github.com/luisxavierxd/Proyecto_IOT/issues/15) Pasar la tablet de protoboard a placa soldada | 2026-11-18 → 2026-11-17 | [#14](https://github.com/luisxavierxd/Proyecto_IOT/issues/14) | ✅ hecho |  |
| ELE-4 | [#17](https://github.com/luisxavierxd/Proyecto_IOT/issues/17) Luz para la cámara de la boya controlada desde la tablet | 2026-11-18 → 2026-11-17 | [#16](https://github.com/luisxavierxd/Proyecto_IOT/issues/16), [#12](https://github.com/luisxavierxd/Proyecto_IOT/issues/12) | ✅ hecho | commits d9321d4 |
| FW-5 | [#22](https://github.com/luisxavierxd/Proyecto_IOT/issues/22) Botones de la tablet: Detección y Luz | 2026-11-18 → 2026-11-17 | [#17](https://github.com/luisxavierxd/Proyecto_IOT/issues/17) | ✅ hecho | commits d9321d4 |
| PI-1 | [#33](https://github.com/luisxavierxd/Proyecto_IOT/issues/33) Iniciar y terminar corridas desde la tablet | 2026-11-18 → 2026-11-17 | — | ✅ hecho | commits d9321d4 |
| PI-5 | [#37](https://github.com/luisxavierxd/Proyecto_IOT/issues/37) Script de revisión de la Pi (check) | 2026-11-18 → 2026-11-17 | — | ✅ hecho | commits b2b61d2 |
| PRU-1 | [#24](https://github.com/luisxavierxd/Proyecto_IOT/issues/24) Prueba y calibración del sensor TDS | 2026-11-18 → 2026-11-21 | [#16](https://github.com/luisxavierxd/Proyecto_IOT/issues/16) | ✅ hecho |  |
| FW-2 | [#19](https://github.com/luisxavierxd/Proyecto_IOT/issues/19) Odometría: distancia recorrida con acelerómetro y brújula | 2026-11-18 → 2026-11-24 | [#18](https://github.com/luisxavierxd/Proyecto_IOT/issues/18) | ✅ hecho | 🔴 ruta crítica |
| PRU-2 | [#25](https://github.com/luisxavierxd/Proyecto_IOT/issues/25) Prueba del magnetómetro / brújula dentro del tubo | 2026-11-20 → 2026-11-24 | [#11](https://github.com/luisxavierxd/Proyecto_IOT/issues/11), [#12](https://github.com/luisxavierxd/Proyecto_IOT/issues/12) | ✅ hecho |  |
| PRU-3 | [#26](https://github.com/luisxavierxd/Proyecto_IOT/issues/26) Prueba del acelerómetro y de la odometría en el banco | 2026-11-20 → 2026-11-25 | [#11](https://github.com/luisxavierxd/Proyecto_IOT/issues/11), [#12](https://github.com/luisxavierxd/Proyecto_IOT/issues/12), [#19](https://github.com/luisxavierxd/Proyecto_IOT/issues/19) | ✅ hecho | 🔴 ruta crítica |
| IA-1 | [#29](https://github.com/luisxavierxd/Proyecto_IOT/issues/29) Dataset de fugas: capturar y etiquetar imágenes | 2026-11-20 → 2026-11-25 | [#11](https://github.com/luisxavierxd/Proyecto_IOT/issues/11), [#48](https://github.com/luisxavierxd/Proyecto_IOT/issues/48) | ✅ hecho |  |
| IA-2 | [#30](https://github.com/luisxavierxd/Proyecto_IOT/issues/30) Entrenar el detector de fugas y compilarlo para el Coral | 2026-11-23 → 2026-11-11 | [#29](https://github.com/luisxavierxd/Proyecto_IOT/issues/29) | ✅ hecho | commits 3a39efc |
| PI-4 | [#36](https://github.com/luisxavierxd/Proyecto_IOT/issues/36) Respaldos de MySQL e InfluxDB | 2026-11-23 → 2026-11-17 | — | ✅ hecho | commits f60555b |

### G5 · Expo Ingenierías · 2026-12-02

Gate G5: Expo Ingenierías (miércoles 2 de diciembre de 2026): prueba de 1 h sin fallas, handheld cerrado, manual del operador, presentación y video demo listos.

| ID | Issue | Inicio → Fin | Pred. | Estado | Notas |
|---|---|---|---|---|---|
| MEC-3 | [#13](https://github.com/luisxavierxd/Proyecto_IOT/issues/13) Diseño del handheld: carcasa de la Pi + pantalla + S3 | 2026-11-17 → 2026-11-27 | [#14](https://github.com/luisxavierxd/Proyecto_IOT/issues/14), [#15](https://github.com/luisxavierxd/Proyecto_IOT/issues/15) | ✅ hecho |  |
| PI-2 | [#34](https://github.com/luisxavierxd/Proyecto_IOT/issues/34) Reporte de inspección por corrida (PDF/CSV) | 2026-11-23 → 2026-11-17 | [#33](https://github.com/luisxavierxd/Proyecto_IOT/issues/33) | ✅ hecho | commits a6fd39a |
| PRU-4 | [#27](https://github.com/luisxavierxd/Proyecto_IOT/issues/27) Autonomía de baterías (handheld y boya) | 2026-11-24 → 2026-11-27 | [#14](https://github.com/luisxavierxd/Proyecto_IOT/issues/14) | ✅ hecho |  |
| DOC-1 | [#38](https://github.com/luisxavierxd/Proyecto_IOT/issues/38) Manual del operador de Ductobot | 2026-11-25 → 2026-11-30 | [#27](https://github.com/luisxavierxd/Proyecto_IOT/issues/27) | ✅ hecho |  |
| PRU-5 | [#28](https://github.com/luisxavierxd/Proyecto_IOT/issues/28) Prueba de integración de 1 h (soak) | 2026-11-26 → 2026-11-28 | [#26](https://github.com/luisxavierxd/Proyecto_IOT/issues/26), [#14](https://github.com/luisxavierxd/Proyecto_IOT/issues/14) | ✅ hecho | 🔴 ruta crítica |
| IA-4 | [#32](https://github.com/luisxavierxd/Proyecto_IOT/issues/32) Validar las fugas por cámara y evitar falsos positivos | 2026-11-27 → 2026-11-30 | [#31](https://github.com/luisxavierxd/Proyecto_IOT/issues/31) | ✅ hecho |  |
| DOC-3 | [#40](https://github.com/luisxavierxd/Proyecto_IOT/issues/40) Presentación y video demo del reto | 2026-11-27 → 2026-12-01 | [#28](https://github.com/luisxavierxd/Proyecto_IOT/issues/28) | ✅ hecho | 🔴 ruta crítica |

## Requisitos del curso (rúbrica TC1004B)

La rúbrica pide al menos 2 sensores y 2 actuadores, inteligencia que resuelva una problemática, 2 ESP32 y una Raspberry Pi, y conexión inalámbrica entre los dos microcontroladores.

| Rubro | Peso | Qué lo cubre | Estado |
|---|---|---|---|
| 1. Sistemas digitales | 40 | ESP-NOW boya↔tablet, JSON por serial tablet↔Pi, I2C a los sensores, HTTP con la GoPro y la web, MQTT (Práctica 2). Lógica: alarma por TDS, fugas por metro, detector de quieta en la odometría, corridas | ✅ |
| 2. Bases de datos | 40 | MySQL (tablas `telemetria`, `fugas`, `eventos`, `estado_pi`; vistas `resumen_corridas`, `tds_por_metro`; diccionario de datos) e InfluxDB, con respaldo diario (PI-4) | ✅ |
| 3. Usabilidad | 20 | Tablet táctil, dashboard web con versión móvil (WEB-4), ductobot.dev (WEB-3), reporte PDF y CSV (PI-2), manual del operador (DOC-1) | ✅ |
| 4. Inteligencia | 40 | Detección de fugas por TDS (automática) y por cámara: filtro de hoyos con OpenCV en la demo (seguimiento entre cuadros y compensación de movimiento) y YOLOv8 (dataset público de drenajes) en el Coral a ~15 fps para campo (IA-3); cada fuga se ubica por metro de tubería | ✅ demo con el filtro; el YOLOv8 queda para campo (no reconoce los hoyos del banco) |
| 5. Sensores y actuadores | 40 | Sensores: MPU6050 (acelerómetro y giroscopio), QMC5883L (brújula), sonda TDS y GoPro HERO4 Silver. Actuadores: pantalla táctil de la tablet (SSD1963, muestra datos, video y alarmas) y LED de estado de la boya (GPIO2, enlace con la tablet, FW-8) | ✅ |
| 6. Administración de proyectos | 20 | Este roadmap (gates y Gantt) y el Project de GitHub (tablero, línea de tiempo, issues con commits) | ✅ |
| 2 ESP32 + Raspberry Pi, enlace inalámbrico | — | Boya (ESP32) + tablet (ESP32-S3) + Raspberry Pi 5; ESP-NOW entre los dos ESP32 | ✅ |
