#!/usr/bin/env python3
"""Prueba el modelo del detector sobre una carpeta de imágenes, sin la GoPro.

Usa el mismo detector que video.py (Coral si está, si no CPU) y deja en la carpeta de salida:
  - cada imagen con sus cajas dibujadas,
  - hoja.jpg: hoja de contactos con todas (nombre y detecciones abajo de cada una),
  - resultados.csv: una fila por detección.

  sudo systemctl stop ductobot-video        # el Coral solo lo puede abrir un programa a la vez
  venv/bin/python probar_modelo.py fotos/ /tmp/prueba --umbral 0.3
  sudo systemctl start ductobot-video

El modelo y las etiquetas salen de MODELO y ETIQUETAS (por defecto ../modelos/fugas_edgetpu.tflite).
"""
from __future__ import annotations

import argparse
import csv
import os
import sys
from pathlib import Path

from PIL import Image, ImageDraw


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("entrada", type=Path, help="carpeta con .jpg/.png")
    p.add_argument("salida", type=Path)
    p.add_argument("--umbral", type=float, default=0.3, help="puntaje mínimo (el servicio usa UMBRAL, 0.5)")
    p.add_argument("--modelo", type=Path, help="otro .tflite (por defecto el de video.py)")
    args = p.parse_args()

    os.environ["UMBRAL"] = str(args.umbral)
    if args.modelo:
        os.environ["MODELO"] = str(args.modelo)
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import video  # noqa: E402  (lee UMBRAL y MODELO al importarse)

    det = video.Detector()
    if det.itp is None:
        sys.exit(f"no se pudo cargar el modelo ({video.MODELO})")
    print(f"detector: {det.modo}, entrada {det.tam[0]}x{det.tam[1]}, umbral {args.umbral}")

    imagenes = sorted(f for f in args.entrada.iterdir() if f.suffix.lower() in (".jpg", ".jpeg", ".png"))
    args.salida.mkdir(parents=True, exist_ok=True)
    miniaturas = []
    with open(args.salida / "resultados.csv", "w", newline="", encoding="utf-8") as fcsv:
        w = csv.writer(fcsv)
        w.writerow(["imagen", "clase", "puntaje", "x", "y", "ancho", "alto"])
        for f in imagenes:
            img = Image.open(f).convert("RGB").resize((video.ANCHO, video.ALTO))
            dets = det.detectar(img)
            if dets:
                video.Video._dibujar(img, dets)
            img.save(args.salida / f.name)
            for d in dets:
                w.writerow([f.name, d["clase"], d["score"], *(round(d[k], 3) for k in ("x", "y", "w", "h"))])
            texto = ", ".join(f"{d['clase']} {d['score']:.2f}" for d in dets) or "sin detecciones"
            print(f"{f.name}: {texto}")
            miniaturas.append((img, f.name, texto))

    # Hoja de contactos: 4 columnas
    tw, th, pie, cols = 324, 180, 30, 4
    filas = (len(miniaturas) + cols - 1) // cols
    hoja = Image.new("RGB", (cols * tw, max(1, filas) * (th + pie)), "white")
    dib = ImageDraw.Draw(hoja)
    for i, (img, nombre, texto) in enumerate(miniaturas):
        x, y = (i % cols) * tw, (i // cols) * (th + pie)
        hoja.paste(img.resize((tw, th)), (x, y))
        dib.text((x + 3, y + th + 2), nombre[:48], fill="black")
        dib.text((x + 3, y + th + 15), texto[:52], fill="red" if texto != "sin detecciones" else "gray")
    hoja.save(args.salida / "hoja.jpg", quality=85)
    print(f"{len(imagenes)} imágenes; hoja de contactos en {args.salida / 'hoja.jpg'}")


if __name__ == "__main__":
    main()
