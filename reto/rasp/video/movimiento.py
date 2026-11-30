"""Cuánto se mueve la imagen de la cámara entre cuadros (la GoPro va en la boya).

Usa correlación de fase de OpenCV sobre el cuadro en gris a la mitad de tamaño: da el desplazamiento
(dx, dy) de un cuadro al siguiente y qué tan confiable es ("respuesta", 0 a 1). Frente a una superficie
sin textura (pared lisa) la respuesta es baja y el desplazamiento no se puede medir: se toma como 0.

Sirve para dos cosas:
  - saber dónde quedó en el cuadro una fuga ya registrada aunque la cámara se mueva, para no volver a
    contarla si el detector la pierde un momento y la vuelve a ver (video.py);
  - "quieta": la imagen casi no se ha movido durante QUIETA_S. Se publica en /estado para usarla después
    como ZUPT de la boya (velocidad 0 cuando la cámara no se mueve).
"""

from __future__ import annotations

import math
import os

import cv2
import numpy as np
from PIL import Image

RESPUESTA_MIN = float(os.environ.get("MOV_RESPUESTA_MIN", "0.1"))   # menos que esto: no se puede medir
QUIETA_VEL = float(os.environ.get("MOV_QUIETA_VEL", "0.03"))         # fracción del cuadro por segundo
QUIETA_S = 1.0


class Movimiento:
    def __init__(self) -> None:
        self.anterior: np.ndarray | None = None
        self.ventana: np.ndarray | None = None
        self.t_anterior = 0.0
        self.velocidad = 0.0          # suavizada, en fracción del cuadro por segundo
        self.quieta_desde: float | None = None
        self.ahora = 0.0

    def actualizar(self, img: Image.Image, ahora: float) -> tuple[float, float]:
        """Desplazamiento del contenido desde el cuadro anterior, en fracción del cuadro (dx, dy)."""
        gris = cv2.cvtColor(np.asarray(img), cv2.COLOR_RGB2GRAY)
        chico = cv2.resize(gris, (gris.shape[1] // 2, gris.shape[0] // 2), interpolation=cv2.INTER_AREA)
        chico = chico.astype(np.float32)
        anterior, t_anterior = self.anterior, self.t_anterior
        self.anterior, self.t_anterior, self.ahora = chico, ahora, ahora
        if anterior is None or anterior.shape != chico.shape:
            self.ventana = cv2.createHanningWindow((chico.shape[1], chico.shape[0]), cv2.CV_32F)
            return 0.0, 0.0
        (dx, dy), respuesta = cv2.phaseCorrelate(anterior, chico, self.ventana)
        if respuesta < RESPUESTA_MIN:
            dx = dy = 0.0
        dx, dy = dx / chico.shape[1], dy / chico.shape[0]
        dt = max(ahora - t_anterior, 1e-3)
        self.velocidad = 0.7 * self.velocidad + 0.3 * math.hypot(dx, dy) / dt
        if self.velocidad < QUIETA_VEL:
            self.quieta_desde = self.quieta_desde or ahora
        else:
            self.quieta_desde = None
        return dx, dy

    @property
    def quieta(self) -> bool:
        return self.quieta_desde is not None and self.ahora - self.quieta_desde >= QUIETA_S
