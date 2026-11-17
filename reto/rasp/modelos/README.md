# Modelo del detector de fugas

`video/video.py` busca aquí:

| Archivo | Qué es |
|---|---|
| `fugas_edgetpu.tflite` | Modelo de detección (TFLite) **compilado para Edge TPU**. Puede ser un SSD con postproceso o un YOLOv8 exportado por Ultralytics (`format=edgetpu`, una sola salida sin NMS). Si no está compilado, corre en CPU (más lento). |
| `etiquetas.txt` | Una clase por línea (`0 fuga`, o solo `fuga`) |

## Estado

En el repo está un YOLOv8 de 15 clases entrenado con un dataset público de drenajes (`etiquetas.txt`: roto, grieta, infiltración, raíces, obstrucción…), guardado como **`fugas_edgetpu.tflite.desactivado`**: con ese nombre `video.py` no lo encuentra.

**Activo en la Pi desde el 2026-11-17:** corre en el Coral (entrada 320×320) a la misma velocidad que el video (~15 fps), y `/estado` dice `detector: coral`. Fuera de un tubo da falsos positivos (esperado: nunca vio otra cosa que drenajes); falta medir cómo le va dentro del tubo del banco (IA-4). Si no distingue las fugas del banco, se entrena uno propio con cuadros de `video/capturar_dataset.sh` (IA-1, IA-2).

Para activarlo (o reactivarlo) en la Pi:

```bash
cd ~/Proyecto_IOT/reto/rasp/modelos
cp fugas_edgetpu.tflite.desactivado fugas_edgetpu.tflite   # copia, para no dejar cambios en git
sudo systemctl restart ductobot-video
```

(`fugas_edgetpu.tflite` sin sufijo no se sube al repo; para desactivarlo, borrar la copia y reiniciar el servicio.)

Sin modelo activo, las fugas se registran por **pico de TDS** (> 900 ppm) o **marcándolas a mano** (botón "Marcar fuga" en la tablet o en la web).

Para reentrenarlo: juntar fotos de la cámara dentro de la tubería (las de `video/fotos/` sirven), etiquetarlas (p. ej. con Label Studio o Roboflow), entrenar y compilar para Edge TPU. La entrada del modelo se escala sola desde el video de 432×240.
