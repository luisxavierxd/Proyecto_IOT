# Modelo del detector de fugas

`video/video.py` busca aquí:

| Archivo | Qué es |
|---|---|
| `fugas_edgetpu.tflite` | Modelo de detección (TFLite) **compilado para Edge TPU**. Puede ser un SSD con postproceso o un YOLOv8 exportado por Ultralytics (`format=edgetpu`, una sola salida sin NMS). Si no está compilado, corre en CPU (más lento). |
| `etiquetas.txt` | Una clase por línea (`0 fuga`, o solo `fuga`) |

## Estado

En el repo está un YOLOv8 de 15 clases entrenado con un dataset público de drenajes (`etiquetas.txt`: roto, grieta, infiltración, raíces, obstrucción…), guardado como **`fugas_edgetpu.tflite.desactivado`**: con ese nombre `video.py` no lo encuentra.

**Probado en la Pi desde el 2026-11-17:** corre en el Coral (entrada 320×320) a la misma velocidad que el video (~15 fps), y `/estado` dice `detector: coral`. Fuera de un tubo da falsos positivos (esperado: nunca vio otra cosa que drenajes), y el 2026-11-29 se vio que **no reconoce los hoyos del banco de la demo** (dominio distinto). Por eso la demo de la Expo usó el filtro de hoyos de OpenCV (`DETECTOR=filtro`, ver [`../video/README.md`](../video/README.md#dos-detectores-filtro-demo-y-modelo-campo)) y este modelo queda como el detector "de campo" (`DETECTOR=modelo`). Para que sirva en el banco habría que entrenar uno propio con cuadros de `video/capturar_dataset.sh` (IA-1).

**Entrenamiento (2026-11-09):** YOLOv8n a 320×320 en la PC de escritorio (RTX 3060), 98 épocas, con un dataset de Roboflow de inspección de drenajes (7 663 imágenes). Los nombres de clase de Roboflow venían rotos y se pusieron a mano; `tubo_atravesado`, `tuberia_agua_atravesada` y `objeto` no son seguros. Compilado para Edge TPU: 3.9 MB, casi toda la red en el Coral.

| Conjunto | Imágenes | Precisión | Recall | mAP50 | mAP50-95 |
|---|---|---|---|---|---|
| valid | 284 | 0.875 | 0.918 | 0.920 | 0.504 |
| test (no se usó al entrenar) | 150 | 0.913 | 0.930 | 0.941 | 0.530 |

Medido el 2026-11-17 con el `best.pt` (PyTorch, antes de cuantizar a int8 para el Coral). Son números optimistas: las imágenes vienen de pocos videos de drenaje y valid/test se parecen mucho a entrenamiento. La prueba que cuenta es dentro del tubo del banco (IA-4).

Para activarlo (o reactivarlo) en la Pi:

```bash
cd ~/Proyecto_IOT/reto/rasp/modelos
cp fugas_edgetpu.tflite.desactivado fugas_edgetpu.tflite   # copia, para no dejar cambios en git
sudo systemctl restart ductobot-video
```

(`fugas_edgetpu.tflite` sin sufijo no se sube al repo; para desactivarlo, borrar la copia y reiniciar el servicio.)

Sin modelo activo, las fugas se registran por **pico de TDS** (> 900 ppm) o **marcándolas a mano** (botón "Marcar fuga" en la tablet o en la web).

Para reentrenarlo: juntar fotos de la cámara dentro de la tubería (las de `video/fotos/` sirven), etiquetarlas (p. ej. con Label Studio o Roboflow), entrenar y compilar para Edge TPU. La entrada del modelo se escala sola desde el video de 432×240.
