# Diseño: túnel simulado con detección en el navegador

Estado: implementado el 2026-12-06 (`src/tunel/`, modo manual en `demo/simulador.ts`).

## Qué es

En la demo del dashboard (GitHub Pages y `npm run demo`), el panel **Video en vivo** deja de mostrar un dibujo fijo y se vuelve la cámara de la boya dentro de un tubo simulado en 3D. El visitante maneja la boya, el **filtro de hoyos** (el mismo algoritmo de `rasp/video/filtro_hoyos.py`, pasado a TypeScript) corre en su navegador sobre cada cuadro, y cada fuga que encuentra entra al dashboard con su metro y su foto, igual que en el sistema real. La distancia, el TDS, la tubería, las alertas y el reporte de la corrida en vivo salen del recorrido del visitante.

La página de la Pi y ductobot.dev no cambian: todo esto vive solo en el modo demo (`config.json` con `demo: true`).

## Decisiones

| Tema | Decisión | Por qué |
|---|---|---|
| IA | Filtro de hoyos portado a TypeScript, con los mismos parámetros | Fue el detector de la Expo; el YOLOv8 está compilado para el Coral y no reconocería hoyos dibujados |
| Render | Túnel por canvas 2D, píxel a píxel, con tablas precalculadas (ángulo y profundidad por píxel) | Sin dependencias; el filtro lee exactamente los píxeles que se ven |
| Resolución | 432×240, la de la vista previa de la GoPro | Mismo tamaño que espera el filtro (áreas relativas al cuadro) |
| Dónde | Dentro del panel Video en vivo del dashboard | El visitante ve el sistema completo reaccionar |

## Piezas

Todo el código de navegador va en `src/tunel/` (lo revisa `tsconfig.app` con la lib DOM).

| Archivo | Qué hace | Depende de |
|---|---|---|
| `src/tunel/pared.ts` | Genera la pared de 40 m de tubo a partir de una semilla: concreto con ruido, juntas cada metro, **8 hoyos** (radio 4–8 cm, oscuros, con un hilo de agua tenue abajo) y distractores: grietas (líneas delgadas), raíces (manchas alargadas e irregulares) y manchas de humedad (bajo contraste). Expone la textura (ángulo × metro) y la lista de hoyos con su posición | nada |
| `src/tunel/camara.ts` | Proyección: para cada píxel de 432×240, el ángulo sobre la pared y la profundidad (tablas que se calculan una vez). Por cuadro: color = textura en (ángulo + giro, metro de la boya + profundidad), con luz que cae con la distancia (luz de buceo) y niebla. También la inversa: de un píxel del cuadro a (ángulo, metro) en la pared | `pared.ts` |
| `src/tunel/filtro.ts` | Puerto de `FiltroHoyos`: gris, desenfoque gaussiano 5×5, fondo con caja de lado `min(ancho, alto)/3`, oscuridad = fondo − gris (o al revés con la imagen oscura), umbral `CONTRASTE` 30, apertura y cierre con elipse 5×5, componentes conectados, contorno (seguimiento de borde), área y perímetro del contorno, envolvente convexa, filtros de área (0.15 % a 12 %), redondez ≥ 0.5 y relleno ≥ 0.75, puntaje, manchas pegadas y persistencia 3 de 5 cuadros. Funciones puras sobre `Uint8ClampedArray` | nada |
| `src/tunel/filtro.worker.ts` | Corre `filtro.ts` en un web worker a ~10 cuadros por segundo, para que la animación no se trabe | `filtro.ts` |
| `src/tunel/TunelPanel.tsx` | El panel: canvas con el cuadro y las cajas de detección, controles, indicadores (metro, velocidad, fugas) y la conexión con el simulador | todo lo anterior |
| `demo/simulador.ts` | La corrida en vivo acepta telemetría y fugas de afuera (modo manual) en lugar de inventarlas | — |

## Controles

- **▲ / ▼** o la rueda del mouse: avanzar y retroceder (velocidad máxima 0.6 m/s; la boya frena sola al soltar).
- **◀ / ▶**: girar la vista dentro del tubo.
- Botones en pantalla equivalentes, para celular (mantener presionado).
- **Auto**: al abrir, la boya avanza sola a 0.3 m/s con la corriente, para que el dashboard se mueva aunque nadie toque nada. Cualquier control lo apaga; el botón Auto lo vuelve a prender.
- Al llegar al metro 40 la boya se detiene (fin del tubo).

## Flujo de datos

```mermaid
sequenceDiagram
    participant P as TunelPanel
    participant W as Worker del filtro
    participant S as Service worker (simulador)
    participant D as Dashboard
    loop cada cuadro (~30 fps)
        P->>P: render del túnel en el metro de la boya
    end
    loop ~10 fps
        P->>W: cuadro 432x240
        W-->>P: hoyos que pasan el filtro (persistencia 3 de 5)
        P->>P: cada caja se lleva a la pared (inversa de la cámara)
    end
    P->>S: POST /sim/estado cada 500 ms (distancia, velocidad, rumbo, TDS)
    P->>S: POST /sim/fuga al confirmar una fuga nueva (metro, confianza, foto JPEG)
    D->>S: las consultas de siempre (api/v2/query, video/estado)
    S-->>D: la corrida en vivo con los datos del visitante
```

- **Una fuga, un registro.** Cada caja se proyecta a la pared con la inversa de la cámara. Si cae a menos de 0.3 m (`MISMA_FUGA_M` del receptor) de una fuga ya registrada, es la misma; si no, es nueva. Como se ubica en la pared y no en la pantalla, no se vuelve a contar al moverse la cámara (lo que en la Pi hace `movimiento.py`).
- **Metro de la fuga:** el de la pared donde está el hoyo.
- **Foto:** el cuadro del momento, con la caja dibujada, en JPEG; el service worker lo guarda en memoria y lo sirve en `video/fotos/<nombre>`, así sale en la lista de fugas y en el reporte.
- **TDS:** 350 ppm de base con ruido, que sube cerca de cada hoyo (campana de ~1 m de ancho, pico de 950 a 1 250 ppm). El simulador aplica las reglas del receptor (fuga por TDS arriba de 900, se rearma abajo de 850), así que también aparecen fugas por TDS.
- **Marcar fuga** sigue funcionando: registra una fuga manual con la foto del cuadro actual.
- **Corrida vieja:** se queda como hoy (generada sola), para que el modo Revisión tenga algo que mostrar.

## Lo que cambió al implementarlo

- **Región de interés.** Dentro de un tubo, el fondo lejano (un círculo oscuro) y los huecos entre las ondas del agua son manchas oscuras y redondas: el filtro las toma por hoyos. Solo cuentan las detecciones cuyo centro cae en la pared a menos de 1.2 m de la boya y fuera del agua (`enRoi` en `camara.ts`). En la Expo no hacía falta porque la cámara apuntaba a la pared.
- **Cuándo se detecta un hoyo.** Visto de lejos, un hoyo en la pared se ve aplastado (en escorzo) y no pasa la redondez de 0.5: el filtro lo encuentra cuando la boya pasa junto a él, entre 0.25 y 0.6 m antes. Por eso la velocidad máxima es 0.4 m/s: más rápido, la persistencia de 3 de 5 cuadros se salta hoyos.
- **Misma fuga:** 0.5 m en lugar de 0.3 m, porque el metro de la caja cambia un poco mientras la boya se acerca; el simulador también descarta una fuga de cámara repetida a menos de 0.5 m.
- **Agua:** la boya flota, así que la franja de abajo es la superficie del agua (un plano), con brillos que se mueven. Los hoyos nunca quedan en esa franja.
- **Sesiones:** cada vez que se abre la página empieza una corrida nueva; la anterior queda para revisar.
- **`?metro=N`** en la dirección arranca la boya en ese metro, para presentar sin esperar.
- **Medido en el tubo completo** (dos semillas, avanzando 3 cm por cuadro): encuentra los 8 hoyos y da de 1 a 4 detecciones falsas en 40 m (raíces).

## Errores y casos raros

- Sin soporte de `OffscreenCanvas` o workers: el filtro corre en el hilo principal a menos cuadros por segundo.
- Si el service worker se reinicia (el navegador lo apaga), la corrida en vivo empieza de nuevo y el panel lo detecta porque el simulador ya no reconoce su sesión: vuelve a mandar el estado desde el metro actual.
- Pestaña oculta: el render y el filtro se pausan (`requestAnimationFrame`); el simulador deja de recibir estado y la boya queda quieta.

## Pruebas

- `filtro.test.ts`, con imágenes generadas en memoria: un disco oscuro sí se detecta; una línea delgada, una mancha alargada y una mancha de bajo contraste no; un disco que aparece en solo 2 de 5 cuadros no se reporta; con la imagen oscura y un disco claro, sí (modo invertido).
- `pared.test.ts`: la misma semilla da la misma pared; los 8 hoyos están dentro del tubo y separados al menos 2 m.
- `camara.test.ts`: la inversa de un píxel lleva al ángulo y metro que la cámara usó para pintarlo.
- `simulador.test.ts`: en modo manual, la telemetría y las fugas que se mandan son las que regresan las consultas, y una fuga por TDS aparece al pasar de 900 ppm.
- Revisión visual con capturas del panel en escritorio y en celular.

## Fuera de alcance

Modo luz apagada, agua que sube y baja, tubos con curvas y el panel con la máscara del filtro (la opción «lo más extravagante»). Se pueden agregar después sobre las mismas piezas.
