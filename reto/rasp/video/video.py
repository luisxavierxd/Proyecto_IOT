#!/usr/bin/env python3
"""Servicio de video de Ductobot: GoPro Hero 4 → ffmpeg → (detector de fugas en el Coral) → MJPEG por HTTP.

Basado en el vision.py de las notas originales (y en KonradIT/goprowifihack para el protocolo de la GoPro):
  - se le pide a la cámara su transmisión de vista previa (/gp/gpControl/execute?p1=gpStream&c1=restart);
  - la cámara manda MPEG-TS (H.264, 432x240) por UDP al puerto 8554 de quien la pidió;
  - hay que mandarle un "keepalive" por UDP cada 2.5 s o deja de transmitir.

Si no hay modelo (../modelos/fugas_edgetpu.tflite) el video funciona igual, solo sin detecciones.
Cuando el detector ve una fuga guarda una foto y la anuncia en /estado ("evento"); el receptor la registra
en las bases con la distancia de la boya en ese momento.

HTTP (puerto 8090; el dashboard web lo usa a través de su Caddy en /video/...):
  GET  /stream.mjpg   video en vivo (multipart MJPEG)
  GET  /snapshot.jpg  último cuadro
  GET  /tableta.jpg?n=<cuadro>  el siguiente cuadro después de <cuadro>, chico (calidad 50) para la pantalla de la S3;
                      espera hasta 1 s a que llegue uno nuevo. El número va en el encabezado X-Cuadro
  GET  /estado        {"conectada", "fps", "ancho", "alto", "detector", "detecciones", "fotos", "evento"}
  GET  /fotos/<f>.jpg fotos guardadas
  POST /captura       guarda el cuadro actual como foto → {"foto": "<archivo>.jpg"}  (?origen=manual|tds)
                      sin ?interno=1 (botón de la web) además se anuncia como fuga manual en "evento"
"""

from __future__ import annotations

import json
import logging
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

from PIL import Image, ImageDraw

log = logging.getLogger("video")

AQUI = Path(__file__).resolve().parent
GOPRO_IP = os.environ.get("GOPRO_IP", "10.5.5.9")
PUERTO_UDP = 8554
PUERTO_HTTP = int(os.environ.get("VIDEO_PUERTO", "8090"))
ANCHO, ALTO, FPS = 432, 240, 15
SIN_CUADROS_S = 5.0          # sin video este tiempo → se reinicia la transmisión
PRIMER_CUADRO_S = 15.0       # al pedirla, ffmpeg tarda unos segundos en analizar el stream y esperar un cuadro clave
MODELO = Path(os.environ.get("MODELO", AQUI.parent / "modelos" / "fugas_edgetpu.tflite"))
ETIQUETAS = Path(os.environ.get("ETIQUETAS", AQUI.parent / "modelos" / "etiquetas.txt"))
UMBRAL = float(os.environ.get("UMBRAL", "0.5"))
CALIDAD_TABLETA = int(os.environ.get("CALIDAD_TABLETA", "50"))   # JPEG para la S3: ~10-15 KB por cuadro
ENTRE_EVENTOS_S = 3.0        # una misma fuga se ve en muchos cuadros: un evento cada 3 s como máximo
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
            self.itp = Interpreter(model_path=str(MODELO), experimental_delegates=[load_delegate("libedgetpu.so.1")])
            self.modo = "coral"
        except (ValueError, OSError, RuntimeError) as exc:
            log.warning("detector: sin Coral (%s); probando en CPU", exc)
            try:
                self.itp = Interpreter(model_path=str(MODELO))
                self.modo = "cpu"
            except (ValueError, RuntimeError) as exc2:
                log.warning("detector: no se pudo cargar el modelo (%s)", exc2)
                return
        self.itp.allocate_tensors()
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

        x = np.asarray(img.resize(self.tam), dtype=self.tipo)[None, ...]
        self.itp.set_tensor(self.indice_entrada, x)
        self.itp.invoke()
        # Salidas de un SSD con postproceso: cajas [1,N,4], clases [1,N], puntajes [1,N], conteo [1].
        # El orden cambia según cómo se exportó; se reconocen por forma y por valores.
        salidas = [self.itp.get_tensor(d["index"]) for d in self.itp.get_output_details()]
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


# ─── Video ───
class Video:
    def __init__(self, detector: Detector) -> None:
        self.detector = detector
        self.cond = threading.Condition()
        self.jpeg: bytes | None = None
        self.cuadro: Image.Image | None = None
        self.numero = 0
        self.ultimo_cuadro = 0.0
        self.inicio_intento = 0.0
        self.fps = 0.0
        self.detecciones: list[dict] = []
        self.evento: dict | None = None
        self.ultimo_evento = 0.0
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
            detecciones = self.detector.detectar(img)
            if detecciones:
                self._dibujar(img, detecciones)
            buf = BytesIO()
            img.save(buf, "JPEG", quality=75)
            with self.cond:
                self.jpeg, self.cuadro = buf.getvalue(), img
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
            if detecciones and ahora - self.ultimo_evento >= ENTRE_EVENTOS_S:
                self.ultimo_evento = ahora
                mejor = max(detecciones, key=lambda d: d["score"])
                foto = self.guardar_foto("camara")
                self.evento = {"id": int(time.time() * 1000), "foto": foto, "origen": "camara", **mejor}
                log.info("fuga detectada: %s %.0f%% → %s", mejor["clase"], mejor["score"] * 100, foto)

    @staticmethod
    def _dibujar(img: Image.Image, detecciones: list[dict]) -> None:
        d = ImageDraw.Draw(img)
        for det in detecciones:
            x0, y0 = det["x"] * ANCHO, det["y"] * ALTO
            x1, y1 = x0 + det["w"] * ANCHO, y0 + det["h"] * ALTO
            d.rectangle([x0, y0, x1, y1], outline=(255, 77, 77), width=3)
            d.text((x0 + 3, max(0, y0 - 12)), f"{det['clase']} {det['score']:.0%}", fill=(255, 77, 77))

    def vigilar(self) -> None:
        """Si ffmpeg se queda esperando datos que no llegan, lo mata para reiniciar la transmisión."""
        while True:
            time.sleep(1)
            if self.proc and self.proc.poll() is None and self._atorado():
                self.proc.kill()

    def guardar_foto(self, origen: str) -> str:
        with self.cond:
            jpeg = self.jpeg
        if jpeg is None:
            return ""
        nombre = f"{datetime.now().strftime('%Y%m%d-%H%M%S-%f')[:-3]}-{origen}.jpg"
        (FOTOS / nombre).write_bytes(jpeg)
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
                            "ancho": ANCHO, "alto": ALTO, "detector": video.detector.modo,
                            "detecciones": video.detecciones if video.conectada else [],
                            "fotos": len(list(FOTOS.glob("*.jpg"))), "evento": video.evento})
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
            if url.path != "/captura":
                self.send_error(404)
                return
            q = parse_qs(url.query)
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
    video = Video(Detector())
    threading.Thread(target=keepalive, daemon=True).start()
    threading.Thread(target=video.correr, daemon=True).start()
    threading.Thread(target=video.vigilar, daemon=True).start()
    log.info("HTTP en :%d (stream.mjpg, snapshot.jpg, estado, fotos/, captura)", PUERTO_HTTP)
    servidor(video).serve_forever()


if __name__ == "__main__":
    main()
