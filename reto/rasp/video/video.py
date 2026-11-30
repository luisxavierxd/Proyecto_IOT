#!/usr/bin/env python3
"""Servicio de video de Ductobot: GoPro Hero 4 → ffmpeg → (detector de fugas en el Coral) → MJPEG por HTTP.

Basado en el vision.py de las notas originales (y en KonradIT/goprowifihack para el protocolo de la GoPro):
  - se le pide a la cámara su transmisión de vista previa (/gp/gpControl/execute?p1=gpStream&c1=restart);
  - la cámara manda MPEG-TS (H.264, 432x240) por UDP al puerto 8554 de quien la pidió;
  - hay que mandarle un "keepalive" por UDP cada 2.5 s o deja de transmitir.

Si no hay modelo (../modelos/fugas_edgetpu.tflite) el video funciona igual, solo sin detecciones.
Con DETECTOR=filtro usa filtro_hoyos.py (hoyos por visión clásica, sin modelo) en lugar del Coral.
Cuando el detector ve una fuga guarda una foto y la anuncia en /estado ("evento"); el receptor la registra
en las bases con la distancia de la boya en ese momento.

HTTP (puerto 8090; el dashboard web lo usa a través de su Caddy en /video/...):
  GET  /stream.mjpg   video en vivo (multipart MJPEG)
  GET  /snapshot.jpg  último cuadro (stream y snapshot van limpios: la web dibuja las cajas con /detecciones)
  GET  /detecciones   {"cuadro", "detecciones"}: solo las cajas del último cuadro, para pedirlo seguido
  GET  /tableta.jpg?n=<cuadro>  el siguiente cuadro después de <cuadro>, chico (calidad 50) para la pantalla de la S3;
                      espera hasta 1 s a que llegue uno nuevo. El número va en el encabezado X-Cuadro
  GET  /estado        {"conectada", "fps", "ancho", "alto", "detector", "deteccion", "detecciones", "fotos", "evento"}
  GET  /fotos/<f>.jpg fotos guardadas
  POST /captura       guarda el cuadro actual como foto → {"foto": "<archivo>.jpg"}  (?origen=manual|tds)
                      sin ?interno=1 (botón de la web) además se anuncia como fuga manual en "evento"
  POST /deteccion?on=1|0  prende o apaga el detector (botón Detección de la tablet, por el receptor).
                      Solo desde la Pi: Caddy no deja pasar este POST
"""

from __future__ import annotations

import json
import logging
import math
import os
import re
import socket
import subprocess
import threading
import time
import urllib.request
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from PIL import Image, ImageDraw, ImageFont

log = logging.getLogger("video")

AQUI = Path(__file__).resolve().parent
GOPRO_IP = os.environ.get("GOPRO_IP", "10.5.5.9")
PUERTO_UDP = 8554
PUERTO_HTTP = int(os.environ.get("VIDEO_PUERTO", "8090"))
ANCHO, ALTO, FPS = 432, 240, 15
ESCALA_FOTO = 2              # las fotos de fugas se guardan al doble (864x480) con la caja dibujada fina
COLOR_CAJA = (255, 77, 77)
SIN_CUADROS_S = 5.0          # sin video este tiempo → se reinicia la transmisión
PRIMER_CUADRO_S = 15.0       # al pedirla, ffmpeg tarda unos segundos en analizar el stream y esperar un cuadro clave
MODELO = Path(os.environ.get("MODELO", AQUI.parent / "modelos" / "fugas_edgetpu.tflite"))
ETIQUETAS = Path(os.environ.get("ETIQUETAS", AQUI.parent / "modelos" / "etiquetas.txt"))
UMBRAL = float(os.environ.get("UMBRAL", "0.5"))
# "filtro": hoyos por visión clásica, sin entrenamiento (demo, filtro_hoyos.py); "modelo": YOLO en el Coral (campo)
DETECTOR = os.environ.get("DETECTOR", "modelo")
CALIDAD_TABLETA = int(os.environ.get("CALIDAD_TABLETA", "50"))   # JPEG para la S3: ~10-15 KB por cuadro
SIN_FUGA_S = 2.0             # una misma fuga se ve en muchos cuadros: un evento cuando aparece, y otro solo si dejó
                             # de verse este tiempo (antes, un hoyo quieto a cuadro registraba una fuga cada 3 s)
OLVIDAR_FUGA_S = 600.0       # una fuga ya registrada se sigue en el cuadro hasta 10 min (luego el error acumulado
                             # de seguir el movimiento ya es grande)
ENTRE_FUGAS_S = float(os.environ.get("ENTRE_FUGAS_S", "3"))  # y nunca dos fugas con menos de esto entre ellas:
                             # si la cámara se mueve rápido, el seguimiento pierde el hoyo y lo volvía a contar
FOTOS = AQUI / "fotos"


# ─── GoPro ───
def gopro(ruta: str) -> str:
    with urllib.request.urlopen(f"http://{GOPRO_IP}/gp/gpControl/{ruta}", timeout=3) as r:
        return r.read().decode(errors="replace")


def iniciar_transmision() -> bool:
    try:
        gopro("command/mode?p=0")                      # modo video: en el menú de ajustes no transmite
        gopro("execute?p1=gpStream&c1=restart")
        return True
    except OSError as exc:
        log.warning("GoPro no contesta en %s (%s); ¿está conectada su Wi-Fi?", GOPRO_IP, exc)
        return False


def keepalive() -> None:
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    while True:
        try:
            s.sendto(b"_GPHD_:0:0:2:0.000000\n", (GOPRO_IP, PUERTO_UDP))
        except OSError:
            pass
        time.sleep(2.5)


# ─── Detector (opcional) ───
def coral_listo(intentos: int = 4) -> bool:
    """Abre el Coral en un proceso aparte hasta que responda.

    Recién conectado (o después de un reinicio), el primer intento de abrirlo falla: se le sube el firmware y
    se vuelve a conectar al USB (1a6e:089a → 18d1:9302). Si ese intento fallido ocurre dentro de este proceso,
    libedgetpu se queda con una transferencia USB colgada y luego tumba el proceso entero
    ("HandleQueuedBulkIn transfer in failed"). En un proceso aparte, al terminar suelta el USB limpio.
    """
    import sys

    prueba = "from ai_edge_litert.interpreter import load_delegate; load_delegate('libedgetpu.so.1')"
    for intento in range(1, intentos + 1):
        r = subprocess.run([sys.executable, "-c", prueba], capture_output=True, timeout=30)
        if r.returncode == 0:
            return True
        log.info("detector: el Coral no abrió (intento %d de %d); reintentando", intento, intentos)
        time.sleep(2)
    return False


class Detector:
    """Modelo SSD de TFLite en el Coral (o en CPU si el modelo no está compilado para Edge TPU)."""

    def __init__(self) -> None:
        self.modo = "sin modelo"
        self.itp = None
        self.etiquetas: dict[int, str] = {}
        if not MODELO.exists():
            log.info("detector: no hay modelo en %s (el video sigue sin detecciones)", MODELO)
            return
        try:
            from ai_edge_litert.interpreter import Interpreter, load_delegate
        except ImportError:
            log.warning("detector: falta ai-edge-litert (pip install ai-edge-litert)")
            return
        try:
            if not coral_listo():
                raise RuntimeError("el Coral no respondió")
            self.itp = Interpreter(model_path=str(MODELO), experimental_delegates=[load_delegate("libedgetpu.so.1")])
            self.modo = "coral"
        except (ValueError, OSError, RuntimeError) as exc:
            log.warning("detector: sin Coral (%s); probando en CPU", exc)
            try:
                self.itp = Interpreter(model_path=str(MODELO))
                self.modo = "cpu"
            except (ValueError, RuntimeError) as exc2:
                log.warning("detector: no se pudo cargar el modelo (%s)", exc2)
                self.itp = None
                return
        try:
            self.itp.allocate_tensors()
        except RuntimeError as exc:
            # Un modelo compilado para Edge TPU (edgetpu-custom-op) no corre en CPU: sin Coral, el video
            # sigue sin detecciones en vez de tumbar el servicio.
            log.warning("detector: el modelo no corre en %s (%s); video sin detecciones",
                        self.modo, str(exc).splitlines()[0])
            self.itp = None
            self.modo = "sin coral" if self.modo == "cpu" else "sin modelo"
            return
        entrada = self.itp.get_input_details()[0]
        self.indice_entrada = entrada["index"]
        self.tam = (int(entrada["shape"][2]), int(entrada["shape"][1]))
        self.tipo = entrada["dtype"]
        if ETIQUETAS.exists():
            for i, linea in enumerate(ETIQUETAS.read_text(encoding="utf-8").splitlines()):
                partes = linea.strip().split(maxsplit=1)
                if len(partes) == 2 and partes[0].isdigit():
                    self.etiquetas[int(partes[0])] = partes[1]
                elif partes:
                    self.etiquetas[i] = linea.strip()
        log.info("detector: %s, entrada %sx%s", self.modo, *self.tam)

    def detectar(self, img: Image.Image) -> list[dict]:
        if self.itp is None:
            return []
        import numpy as np

        detalles = self.itp.get_output_details()
        if len(detalles) == 1:
            return self._detectar_yolo(img, detalles[0])
        x = np.asarray(img.resize(self.tam), dtype=self.tipo)[None, ...]
        self.itp.set_tensor(self.indice_entrada, x)
        self.itp.invoke()
        # Salidas de un SSD con postproceso: cajas [1,N,4], clases [1,N], puntajes [1,N], conteo [1].
        # El orden cambia según cómo se exportó; se reconocen por forma y por valores.
        salidas = [self.itp.get_tensor(d["index"]) for d in detalles]
        cajas = next(s for s in salidas if s.ndim == 3)[0]
        planas = [s[0] for s in salidas if s.ndim == 2]
        clases, puntajes = planas[0], planas[1]
        if np.all(np.mod(puntajes, 1) == 0) and not np.all(np.mod(clases, 1) == 0):
            clases, puntajes = puntajes, clases
        res = []
        for (y0, x0, y1, x1), c, p in zip(cajas, clases, puntajes):
            if p >= UMBRAL:
                res.append({"clase": self.etiquetas.get(int(c), str(int(c))), "score": round(float(p), 3),
                            "x": float(x0), "y": float(y0), "w": float(x1 - x0), "h": float(y1 - y0)})
        return res

    def _detectar_yolo(self, img: Image.Image, salida: dict) -> list[dict]:
        """YOLOv8 exportado por Ultralytics (format=edgetpu): una sola salida [1, 4+clases, N] sin NMS.
        Las cajas vienen como centro x, centro y, ancho, alto, ya en fracción de la imagen (0 a 1)."""
        import numpy as np

        # La entrada int8 representa la imagen en 0..1: se cuantiza con la escala y el cero del modelo
        x = np.asarray(img.resize(self.tam), dtype=np.float32)[None, ...] / 255.0
        escala, cero = self.itp.get_input_details()[0]["quantization"]
        if self.tipo != np.float32 and escala:
            x = np.clip(np.round(x / escala + cero), np.iinfo(self.tipo).min, np.iinfo(self.tipo).max)
        self.itp.set_tensor(self.indice_entrada, x.astype(self.tipo))
        self.itp.invoke()
        y = self.itp.get_tensor(salida["index"])[0].astype(np.float32)
        escala, cero = salida["quantization"]
        if escala:
            y = (y - cero) * escala
        cajas, puntajes_clase = y[:4].T, y[4:].T          # [N,4], [N,clases]
        clases = puntajes_clase.argmax(1)
        puntajes = puntajes_clase.max(1)
        orden = np.argsort(-puntajes)
        orden = orden[puntajes[orden] >= UMBRAL]
        # NMS sencillo: se queda con la caja más segura y descarta las que se le encimen más de 45 %
        elegidas: list[int] = []
        for i in orden:
            if all(_iou(cajas[i], cajas[j]) < 0.45 for j in elegidas):
                elegidas.append(int(i))
            if len(elegidas) == 20:
                break
        res = []
        for i in elegidas:
            cx, cy, w, h = (float(v) for v in cajas[i])
            res.append({"clase": self.etiquetas.get(int(clases[i]), str(int(clases[i]))),
                        "score": round(float(puntajes[i]), 3),
                        "x": max(0.0, cx - w / 2), "y": max(0.0, cy - h / 2), "w": w, "h": h})
        return res


def _iou(a, b) -> float:
    """Intersección sobre unión de dos cajas (centro x, centro y, ancho, alto)."""
    ax0, ay0, ax1, ay1 = a[0] - a[2] / 2, a[1] - a[3] / 2, a[0] + a[2] / 2, a[1] + a[3] / 2
    bx0, by0, bx1, by1 = b[0] - b[2] / 2, b[1] - b[3] / 2, b[0] + b[2] / 2, b[1] + b[3] / 2
    inter = max(0.0, min(ax1, bx1) - max(ax0, bx0)) * max(0.0, min(ay1, by1) - max(ay0, by0))
    union = a[2] * a[3] + b[2] * b[3] - inter
    return inter / union if union > 0 else 0.0


def _misma_fuga(a: dict, b: dict) -> bool:
    """Misma fuga en otro cuadro: los centros a menos del tamaño de la caja (cajas con x, y de la esquina, w, h)."""
    dx = (a["x"] + a["w"] / 2) - (b["x"] + b["w"] / 2)
    dy = (a["y"] + a["h"] / 2) - (b["y"] + b["h"] / 2)
    return (dx * dx + dy * dy) ** 0.5 < max(a["w"], a["h"], b["w"], b["h"])


_fuentes: dict[int, ImageFont.ImageFont] = {}


def _fuente(tam: int) -> ImageFont.ImageFont:
    """Fuente de Pillow (viene incluida, no depende de las del sistema) en ese tamaño."""
    if tam not in _fuentes:
        try:
            _fuentes[tam] = ImageFont.load_default(size=tam)
        except (TypeError, OSError):   # Pillow viejo o sin FreeType: la fuente de mapa de bits
            _fuentes[tam] = ImageFont.load_default()
    return _fuentes[tam]


# ─── Video ───
class Video:
    def __init__(self, detector: Detector) -> None:
        self.detector = detector
        self.cond = threading.Condition()
        self.jpeg: bytes | None = None
        self.cuadro: Image.Image | None = None    # para la S3 (con cajas)
        self.limpio: Image.Image | None = None    # sin cajas (el de self.jpeg)
        self.numero = 0
        self.ultimo_cuadro = 0.0
        self.inicio_intento = 0.0
        self.fps = 0.0
        self.detecciones: list[dict] = []
        self.deteccion = True   # el botón Detección de la tablet la apaga
        self.evento: dict | None = None
        self.recientes: list[tuple[float, dict]] = []   # detecciones de los últimos SIN_FUGA_S, para seguir cada fuga
        self.ultima_fuga = float("-inf")
        # movimiento de la cámara (movimiento.py) y dónde quedaron en el cuadro las fugas ya registradas
        try:
            from movimiento import Movimiento
            self.movimiento: "Movimiento | None" = Movimiento()
        except ImportError:   # sin OpenCV: sin seguimiento por movimiento
            self.movimiento = None
        self.fugas_vistas: list[dict] = []   # {"x", "y": centro predicho (fracción del cuadro), "t": cuándo}
        self.proc: subprocess.Popen | None = None
        self._tableta: tuple[int, bytes] = (-1, b"")
        FOTOS.mkdir(exist_ok=True)

    def jpeg_tableta(self, despues_de: int) -> tuple[int, bytes] | None:
        """Cuadro chico para la S3, el siguiente a `despues_de`. Se codifica una vez por cuadro aunque lo pidan varios."""
        with self.cond:
            self.cond.wait_for(lambda: self.numero != despues_de, timeout=1)
            numero, img = self.numero, self.cuadro
        if img is None or numero == despues_de:
            return None
        if self._tableta[0] != numero:
            buf = BytesIO()
            img.save(buf, "JPEG", quality=CALIDAD_TABLETA)   # baseline (no progresivo): lo pide el decodificador de la S3
            self._tableta = (numero, buf.getvalue())
        return self._tableta

    @property
    def conectada(self) -> bool:
        return time.monotonic() - self.ultimo_cuadro < SIN_CUADROS_S

    def _atorado(self) -> bool:
        ahora = time.monotonic()
        if self.ultimo_cuadro < self.inicio_intento:  # todavía no llega el primer cuadro de este intento
            return ahora - self.inicio_intento > PRIMER_CUADRO_S
        return ahora - self.ultimo_cuadro > SIN_CUADROS_S

    def correr(self) -> None:
        while True:
            if not iniciar_transmision():
                time.sleep(3)
                continue
            self.proc = subprocess.Popen(
                ["ffmpeg", "-hide_banner", "-loglevel", "error", "-fflags", "nobuffer", "-flags", "low_delay",
                 "-probesize", "500000", "-analyzeduration", "1000000",
                 "-i", f"udp://0.0.0.0:{PUERTO_UDP}?overrun_nonfatal=1&fifo_size=5000000",
                 "-vf", f"scale={ANCHO}:{ALTO},fps={FPS}", "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"],
                stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
            log.info("transmisión pedida; esperando video")
            self.inicio_intento = time.monotonic()
            self._leer(self.proc)
            self.proc.kill()
            self.proc.wait()
            self.fps = 0.0
            log.warning("sin video: reiniciando la transmisión")

    def _leer(self, proc: subprocess.Popen) -> None:
        tam = ANCHO * ALTO * 3
        t_fps, n_fps = time.monotonic(), 0
        while True:
            datos = proc.stdout.read(tam)
            if len(datos) < tam:
                return  # el vigilante mató ffmpeg, o ffmpeg terminó
            img = Image.frombytes("RGB", (ANCHO, ALTO), datos)
            detecciones = self.detector.detectar(img) if self.deteccion else []
            # la web recibe el cuadro limpio y dibuja las cajas ella misma (en HD, con /detecciones);
            # la S3 lo recibe con las cajas ya dibujadas
            buf = BytesIO()
            img.save(buf, "JPEG", quality=80)
            tableta = img
            if detecciones:
                tableta = img.copy()
                self._dibujar(tableta, detecciones)
            with self.cond:
                self.jpeg, self.cuadro, self.limpio = buf.getvalue(), tableta, img
                self.numero += 1
                self.detecciones = detecciones
                self.cond.notify_all()
            ahora = time.monotonic()
            if self.ultimo_cuadro < self.inicio_intento:
                log.info("video recibido")
            self.ultimo_cuadro = ahora
            n_fps += 1
            if ahora - t_fps >= 1:
                self.fps, t_fps, n_fps = n_fps / (ahora - t_fps), ahora, 0
            if self.movimiento:
                # las fugas ya registradas se mueven en el cuadro igual que la imagen
                dx, dy = self.movimiento.actualizar(img, ahora)
                for f in self.fugas_vistas:
                    f["x"] += dx
                    f["y"] += dy
                self.fugas_vistas = [f for f in self.fugas_vistas if -1 < f["x"] < 2 and -1 < f["y"] < 2
                                     and ahora - f["t"] < OLVIDAR_FUGA_S]
            # una detección es fuga nueva si no hubo ninguna cerca en los últimos SIN_FUGA_S (la cámara se mueve
            # poco entre cuadros, así que cada fuga se va siguiendo mientras esté a cuadro)
            self.recientes = [(t, d) for t, d in self.recientes if ahora - t <= SIN_FUGA_S]
            nuevas = [d for d in detecciones if not any(_misma_fuga(d, r) for _, r in self.recientes)]
            self.recientes += [(ahora, d) for d in detecciones]
            if nuevas and ahora - self.ultima_fuga >= ENTRE_FUGAS_S:
                self.ultima_fuga = ahora
                mejor = max(nuevas, key=lambda d: d["score"])
                cx, cy = mejor["x"] + mejor["w"] / 2, mejor["y"] + mejor["h"] / 2
                radio = max(mejor["w"], mejor["h"], 0.05) * 1.5
                if any(math.hypot(cx - f["x"], cy - f["y"]) < radio for f in self.fugas_vistas):
                    # el detector la perdió un momento, pero la cámara no se ha movido: es la misma
                    log.info("hoyo en (%.2f, %.2f): misma fuga que una ya registrada (la cámara no se movió)", cx, cy)
                    continue
                self.fugas_vistas.append({"x": cx, "y": cy, "t": ahora})
                foto = self.guardar_foto("camara")
                self.evento = {"id": int(time.time() * 1000), "foto": foto, "origen": "camara", **mejor}
                log.info("fuga detectada: %s %.0f%% → %s", mejor["clase"], mejor["score"] * 100, foto)

    @staticmethod
    def _dibujar(img: Image.Image, detecciones: list[dict]) -> None:
        """Caja con borde oscuro por fuera y por dentro (se distingue sobre fondo claro aunque el JPEG emborrone el
        color) y etiqueta con fondo sólido. Todo se escala con el tamaño del cuadro."""
        ancho, alto = img.size
        k = ancho / ANCHO                                  # 1 en la S3, 2 en la web
        grueso = max(2, round(2 * k))
        fuente = _fuente(round(11 * k))
        d = ImageDraw.Draw(img)
        for det in detecciones:
            x0, y0 = round(det["x"] * ancho), round(det["y"] * alto)
            x1, y1 = round(x0 + det["w"] * ancho), round(y0 + det["h"] * alto)
            sombra = (20, 20, 20)
            d.rectangle([x0 - grueso, y0 - grueso, x1 + grueso, y1 + grueso], outline=sombra, width=1)
            d.rectangle([x0 - grueso + 1, y0 - grueso + 1, x1 + grueso - 1, y1 + grueso - 1], outline=COLOR_CAJA, width=grueso)
            d.rectangle([x0 + 1, y0 + 1, x1 - 1, y1 - 1], outline=sombra, width=1)
            texto = f"{det['clase']} {det['score']:.0%}"
            izq, arr, der, aba = d.textbbox((0, 0), texto, font=fuente)
            margen = max(2, round(2 * k))
            tw, th = der - izq + 2 * margen, aba - arr + 2 * margen
            tx = min(max(0, x0 - grueso), ancho - tw)
            ty = y0 - grueso - th if y0 - grueso - th >= 0 else y1 + grueso   # arriba de la caja, o abajo si no cabe
            d.rectangle([tx, ty, tx + tw, ty + th], fill=COLOR_CAJA)
            d.text((tx + margen - izq, ty + margen - arr), texto, font=fuente, fill=(255, 255, 255))

    def vigilar(self) -> None:
        """Si ffmpeg se queda esperando datos que no llegan, lo mata para reiniciar la transmisión."""
        while True:
            time.sleep(1)
            if self.proc and self.proc.poll() is None and self._atorado():
                self.proc.kill()

    def guardar_foto(self, origen: str) -> str:
        """Foto del cuadro actual al doble de tamaño, con las cajas de ese cuadro dibujadas (para el reporte)."""
        with self.cond:
            img, detecciones = self.limpio, self.detecciones
        if img is None:
            return ""
        foto = img.resize((ANCHO * ESCALA_FOTO, ALTO * ESCALA_FOTO), Image.BICUBIC)
        if detecciones:
            self._dibujar(foto, detecciones)
        nombre = f"{datetime.now().strftime('%Y%m%d-%H%M%S-%f')[:-3]}-{origen}.jpg"
        foto.save(FOTOS / nombre, "JPEG", quality=85)
        return nombre


# ─── HTTP ───
def servidor(video: Video) -> ThreadingHTTPServer:
    class Manejador(BaseHTTPRequestHandler):
        def log_message(self, *args):  # sin una línea de log por petición
            pass

        def _json(self, obj: dict, codigo: int = 200) -> None:
            cuerpo = json.dumps(obj).encode()
            self.send_response(codigo)
            self.send_header("Content-Type", "application/json")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(cuerpo)))
            self.end_headers()
            self.wfile.write(cuerpo)

        def _jpeg(self, datos: bytes) -> None:
            self.send_response(200)
            self.send_header("Content-Type", "image/jpeg")
            self.send_header("Content-Length", str(len(datos)))
            self.end_headers()
            self.wfile.write(datos)

        def do_GET(self) -> None:
            ruta = urlparse(self.path).path
            if ruta == "/estado":
                self._json({"conectada": video.conectada, "fps": round(video.fps, 1) if video.conectada else 0,
                            "ancho": ANCHO, "alto": ALTO, "detector": video.detector.modo, "deteccion": video.deteccion,
                            "detecciones": video.detecciones if video.conectada else [],
                            "fotos": len(list(FOTOS.glob("*.jpg"))), "evento": video.evento,
                            # la imagen casi no se ha movido en ~1 s (para un ZUPT de la boya más adelante)
                            "quieta": bool(video.movimiento and video.conectada and video.movimiento.quieta),
                            "movimiento": round(video.movimiento.velocidad, 3) if video.movimiento else None})
            elif ruta == "/detecciones":
                # ligero, para que la web dibuje las cajas encima del video cada ~150 ms
                self._json({"cuadro": video.numero, "detecciones": video.detecciones if video.conectada else []})
            elif ruta == "/snapshot.jpg":
                if video.jpeg:
                    self._jpeg(video.jpeg)
                else:
                    self.send_error(503, "sin video")
            elif ruta == "/tableta.jpg":
                q = parse_qs(urlparse(self.path).query)
                r = video.jpeg_tableta(int(q.get("n", ["-1"])[0]))
                if not r:
                    self.send_error(503, "sin video")
                    return
                self.send_response(200)
                self.send_header("Content-Type", "image/jpeg")
                self.send_header("Content-Length", str(len(r[1])))
                self.send_header("X-Cuadro", str(r[0]))
                self.end_headers()
                self.wfile.write(r[1])
            elif ruta == "/stream.mjpg":
                self._stream()
            elif m := re.fullmatch(r"/fotos/([\w.-]+\.jpg)", ruta):
                archivo = FOTOS / m.group(1)
                if archivo.is_file():
                    self._jpeg(archivo.read_bytes())
                else:
                    self.send_error(404)
            else:
                self.send_error(404)

        def do_POST(self) -> None:
            url = urlparse(self.path)
            q = parse_qs(url.query)
            if url.path == "/deteccion":
                video.deteccion = q.get("on", ["1"])[0] == "1"
                log.info("detector %s desde la tablet", "prendido" if video.deteccion else "apagado")
                self._json({"deteccion": video.deteccion})
                return
            if url.path != "/captura":
                self.send_error(404)
                return
            origen = q.get("origen", ["manual"])[0]
            origen = origen if origen in ("manual", "tds", "camara") else "manual"
            foto = video.guardar_foto(origen)
            if "interno" not in q:
                # botón "Marcar fuga" de la web: se anuncia como evento para que el receptor la registre
                # (cuando el receptor pide la foto, manda ?interno=1 porque él ya la está registrando)
                video.evento = {"id": int(time.time() * 1000), "foto": foto, "origen": "manual", "clase": "manual", "score": 1.0}
            self._json({"foto": foto})

        def _stream(self) -> None:
            self.send_response(200)
            self.send_header("Content-Type", "multipart/x-mixed-replace; boundary=cuadro")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            visto = -1
            try:
                while True:
                    with video.cond:
                        video.cond.wait_for(lambda: video.numero != visto, timeout=5)
                        jpeg, visto = video.jpeg, video.numero
                    if jpeg is None:
                        continue
                    self.wfile.write(b"--cuadro\r\nContent-Type: image/jpeg\r\nContent-Length: "
                                     + str(len(jpeg)).encode() + b"\r\n\r\n" + jpeg + b"\r\n")
            except (BrokenPipeError, ConnectionResetError):
                pass  # el navegador cerró la pestaña

    srv = ThreadingHTTPServer(("0.0.0.0", PUERTO_HTTP), Manejador)
    srv.daemon_threads = True
    return srv


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s", datefmt="%H:%M:%S")
    if DETECTOR == "filtro":
        from filtro_hoyos import FiltroHoyos
        detector = FiltroHoyos()
        log.info("detector: filtro de hoyos (sin modelo)")
    else:
        detector = Detector()
    video = Video(detector)
    threading.Thread(target=keepalive, daemon=True).start()
    threading.Thread(target=video.correr, daemon=True).start()
    threading.Thread(target=video.vigilar, daemon=True).start()
    log.info("HTTP en :%d (stream.mjpg, snapshot.jpg, estado, fotos/, captura)", PUERTO_HTTP)
    servidor(video).serve_forever()


if __name__ == "__main__":
    main()
