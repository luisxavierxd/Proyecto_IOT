# Modelo del detector de fugas

`video/video.py` busca aquí:

| Archivo | Qué es |
|---|---|
| `fugas_edgetpu.tflite` | Modelo de detección (TFLite) **compilado para Edge TPU**. Puede ser un SSD con postproceso o un YOLOv8 exportado por Ultralytics (`format=edgetpu`, una sola salida sin NMS). Si no está compilado, corre en CPU (más lento). |
| `etiquetas.txt` | Una clase por línea (`0 fuga`, o solo `fuga`) |

## Estado

En el repo está un YOLOv8 de 15 clases entrenado con un dataset público de drenajes (`etiquetas.txt`: roto, grieta, infiltración, raíces, obstrucción…), guardado como **`fugas_edgetpu.tflite.desactivado`**. Fuera de un tubo da muchos falsos positivos con puntaje alto (medido el 2026-11-17 con `video/probar_modelo.py`: 14 de 40 fotos del salón, hasta 0.91); falta medirlo dentro del tubo del banco (IA-4): con ese nombre `video.py` no lo encuentra y el video corre sin detecciones. Para activarlo en la Pi:

```bash
cd ~/Proyecto_IOT/reto/rasp/modelos
cp fugas_edgetpu.tflite.desactivado fugas_edgetpu.tflite   # copia, para no dejar cambios en git
sudo systemctl restart ductobot-video
```

(`fugas_edgetpu.tflite` sin sufijo no se sube al repo; para desactivarlo, borrar la copia y reiniciar el servicio.)

Sin modelo activo, las fugas se registran por **pico de TDS** (> 900 ppm) o **marcándolas a mano** (botón "Marcar fuga" en la tablet o en la web).

Para reentrenarlo: juntar fotos de la cámara dentro de la tubería (las de `video/fotos/` sirven), etiquetarlas (p. ej. con Label Studio o Roboflow), entrenar y compilar para Edge TPU. La entrada del modelo se escala sola desde el video de 432×240.
