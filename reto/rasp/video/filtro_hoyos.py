"""Detector de hoyos por filtrado (sin entrenamiento), para la demo con la cámara de frente a la pared.

Un hoyo se ve como una mancha oscura y redonda sobre una superficie clara. Por cada cuadro:
  1. gris y suavizado;
  2. fondo = la misma imagen muy borrosa; "oscuridad" = fondo - gris. Así no importa si la luz es pareja:
     se busca lo que es más oscuro que lo que tiene alrededor;
  3. se quedan los pixeles con oscuridad > CONTRASTE y se limpian con apertura/cierre;
  4. de cada contorno se revisa área, redondez (4·pi·área/perímetro²) y qué tan relleno está;
  5. persistencia: solo se reporta un hoyo que aparece en el mismo lugar en VISTO_EN de los últimos VENTANA
     cuadros (evita parpadeos y eventos falsos en la base de datos).

Se usa con DETECTOR=filtro en video.py. Los números se ajustan con variables de entorno (FILTRO_CONTRASTE…)
o probándolo sobre fotos: python filtro_hoyos.py carpeta_con_jpg/ carpeta_salida/
"""

from __future__ import annotations

import math
import os
from collections import deque

import cv2
import numpy as np
from PIL import Image

CONTRASTE = float(os.environ.get("FILTRO_CONTRASTE", "30"))       # qué tan más oscuro que el fondo (0-255)
AREA_MIN = float(os.environ.get("FILTRO_AREA_MIN", "0.0015"))     # fracción del cuadro (~150 px a 432x240)
AREA_MAX = float(os.environ.get("FILTRO_AREA_MAX", "0.12"))
REDONDEZ_MIN = float(os.environ.get("FILTRO_REDONDEZ", "0.5"))    # 1 = círculo perfecto (los hoyos de borde roto dan ~0.55)
RELLENO_MIN = float(os.environ.get("FILTRO_RELLENO", "0.75"))     # área / área de su envolvente convexa
VENTANA, VISTO_EN = 5, 3
# Luz apagada: si el brillo promedio del cuadro baja de esto (0-255) se buscan manchas claras en vez de oscuras.
# FILTRO_INVERTIR=1 o 0 lo fija a mano; "auto" lo decide en cada cuadro.
OSCURO = float(os.environ.get("FILTRO_OSCURO", "60"))
INVERTIR = os.environ.get("FILTRO_INVERTIR", "auto")


def invertido(gris: np.ndarray) -> bool:
    if INVERTIR in ("0", "1"):
        return INVERTIR == "1"
    return float(gris.mean()) < OSCURO


class FiltroHoyos:
    modo = "filtro"

    def __init__(self) -> None:
        self.historial: deque[list[dict]] = deque(maxlen=VENTANA)

    def candidatos(self, img: Image.Image) -> tuple[list[dict], np.ndarray]:
        """Hoyos en un solo cuadro (sin persistencia). Regresa también la máscara, para depurar."""
        gris = cv2.cvtColor(np.asarray(img), cv2.COLOR_RGB2GRAY)
        alto, ancho = gris.shape
        gris = cv2.GaussianBlur(gris, (5, 5), 0)
        lado = (min(ancho, alto) // 3) | 1                       # impar, más grande que un hoyo
        fondo = cv2.blur(gris, (lado, lado))
        # Con la luz prendida el hoyo es una mancha oscura sobre la pared clara; con la luz apagada se ve al revés:
        # fondo negro y la fuga blanca (entra luz por el hoyo). Se decide por el brillo promedio del cuadro.
        if invertido(gris):
            oscuridad = cv2.subtract(gris, fondo)                # "oscuridad" = qué tan más claro que el fondo
        else:
            oscuridad = cv2.subtract(fondo, gris)                # 0 donde es igual o más claro que el fondo
        mascara = (oscuridad > CONTRASTE).astype(np.uint8) * 255
        nucleo = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
        mascara = cv2.morphologyEx(mascara, cv2.MORPH_OPEN, nucleo)
        mascara = cv2.morphologyEx(mascara, cv2.MORPH_CLOSE, nucleo)

        res = []
        total = ancho * alto
        contornos, _ = cv2.findContours(mascara, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        for c in contornos:
            area = cv2.contourArea(c)
            if not AREA_MIN * total <= area <= AREA_MAX * total:
                continue
            perimetro = cv2.arcLength(c, True)
            redondez = 4 * math.pi * area / (perimetro * perimetro) if perimetro else 0
            relleno = area / max(cv2.contourArea(cv2.convexHull(c)), 1)
            if redondez < REDONDEZ_MIN or relleno < RELLENO_MIN:
                continue
            x, y, w, h = cv2.boundingRect(c)
            dentro = np.zeros_like(mascara)
            cv2.drawContours(dentro, [c], -1, 255, -1)
            contraste = float(cv2.mean(oscuridad, mask=dentro)[0])
            # puntaje: qué tan redondo y qué tan oscuro (un hoyo real anda en 100+ de contraste)
            score = round(min(1.0, 0.5 * redondez + 0.5 * min(1.0, contraste / 100)), 3)
            res.append({"clase": "hoyo", "score": score,
                        "x": x / ancho, "y": y / alto, "w": w / ancho, "h": h / alto})
        # la sombra de un hoyo sale como otra mancha pegada a él: de las que están pegadas se queda la más segura
        unicos: list[dict] = []
        for d in sorted(res, key=lambda d: -d["score"]):
            if not any(_pegados(d, u) for u in unicos):
                unicos.append(d)
        return unicos, mascara

    def detectar(self, img: Image.Image) -> list[dict]:
        actuales, _ = self.candidatos(img)
        self.historial.append(actuales)
        return [d for d in actuales
                if sum(any(_cerca(d, o) for o in cuadro) for cuadro in self.historial) >= VISTO_EN]


def _pegados(a: dict, b: dict) -> bool:
    """Dos manchas del mismo hoyo (hoyo y su sombra): centros a menos del tamaño de la mayor."""
    dx = (a["x"] + a["w"] / 2) - (b["x"] + b["w"] / 2)
    dy = (a["y"] + a["h"] / 2) - (b["y"] + b["h"] / 2)
    return math.hypot(dx, dy) < max(a["w"], a["h"], b["w"], b["h"]) * 1.5


def _cerca(a: dict, b: dict) -> bool:
    """Mismo hoyo en otro cuadro: los centros a menos de la mitad del tamaño del hoyo."""
    dx = (a["x"] + a["w"] / 2) - (b["x"] + b["w"] / 2)
    dy = (a["y"] + a["h"] / 2) - (b["y"] + b["h"] / 2)
    return math.hypot(dx, dy) < max(a["w"], a["h"]) / 2


if __name__ == "__main__":
    # Prueba sobre fotos: dibuja las cajas y guarda la máscara al lado de cada imagen
    import sys
    from pathlib import Path

    from PIL import ImageDraw

    entrada, salida = Path(sys.argv[1]), Path(sys.argv[2])
    salida.mkdir(parents=True, exist_ok=True)
    filtro = FiltroHoyos()
    for f in sorted(entrada.glob("*.jpg")):
        img = Image.open(f).convert("RGB")
        dets, mascara = filtro.candidatos(img)
        d = ImageDraw.Draw(img)
        for h in dets:
            x0, y0 = h["x"] * img.width, h["y"] * img.height
            d.rectangle([x0, y0, x0 + h["w"] * img.width, y0 + h["h"] * img.height], outline=(255, 77, 77), width=2)
            d.text((x0, max(0, y0 - 11)), f"{h['score']:.0%}", fill=(255, 77, 77))
        lado = Image.new("RGB", (img.width * 2, img.height))
        lado.paste(img, (0, 0))
        lado.paste(Image.fromarray(mascara).convert("RGB"), (img.width, 0))
        lado.save(salida / f.name)
        print(f.name, [(h["clase"], h["score"]) for h in dets])
