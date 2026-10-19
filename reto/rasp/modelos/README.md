# Modelo del detector de fugas

`video/video.py` busca aquí:

| Archivo | Qué es |
|---|---|
| `fugas_edgetpu.tflite` | Modelo de detección SSD (TFLite) **compilado para Edge TPU** (`edgetpu_compiler`). Si no está compilado, corre en CPU (más lento). |
| `etiquetas.txt` | Una clase por línea (`0 fuga`, o solo `fuga`) |

Los `.tflite` no se suben al repo (pesan); se copian a la Pi:

```bash
scp fugas_edgetpu.tflite etiquetas.txt iot@<pi>:~/Proyecto_IOT/reto/rasp/modelos/
sudo systemctl restart ductobot-video
```

**Todavía no hay modelo.** Sin él, el video funciona igual y las fugas se registran por **pico de TDS** (> 900 ppm) o **marcándolas a mano** (botón "Marcar fuga" en la tablet o en la web).

Para entrenarlo: juntar fotos de la cámara dentro de la tubería (las de `video/fotos/` sirven), etiquetarlas (p. ej. con Label Studio o Roboflow), entrenar un SSD MobileNet / EfficientDet-Lite con TensorFlow Lite Model Maker y compilarlo con `edgetpu_compiler`. La entrada del modelo se escala sola desde el video de 432×240.
