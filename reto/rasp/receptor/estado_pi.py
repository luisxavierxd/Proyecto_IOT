"""Estado de la Raspberry Pi que se le manda a la S3 cada segundo (y se guarda en las bases).

Lo lento (internet, Tailscale, Coral) se revisa cada 5 s y se guarda; la temperatura se lee siempre.
GoPro, fps y detecciones los da el servicio de video (video/video.py, http://127.0.0.1:8090/estado).
"""

from __future__ import annotations

import glob
import json
import socket
import subprocess
import time
import urllib.request
from pathlib import Path

REVISAR_CADA_S = 5.0
VIDEO_URL = "http://127.0.0.1:8090"

# Coral USB: 1a6e:089a antes de cargar el modelo, 18d1:9302 después
IDS_CORAL = {("1a6e", "089a"), ("18d1", "9302")}


def temp_cpu() -> float:
    try:
        return int(Path("/sys/class/thermal/thermal_zone0/temp").read_text()) / 1000
    except (OSError, ValueError):
        return 0.0


def hay_internet() -> bool:
    try:
        socket.create_connection(("1.1.1.1", 53), timeout=1).close()
        return True
    except OSError:
        return False


def tailscale_ok() -> bool:
    try:
        r = subprocess.run(["tailscale", "status", "--json"], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=2)
        return json.loads(r.stdout or "{}").get("BackendState") == "Running"
    except (OSError, subprocess.SubprocessError, ValueError, AttributeError):
        return False


def hay_coral() -> bool:
    if Path("/dev/apex_0").exists():  # Coral PCIe / M.2
        return True
    for d in glob.glob("/sys/bus/usb/devices/*/idVendor"):
        base = Path(d).parent
        try:
            if (base.joinpath("idVendor").read_text().strip(), base.joinpath("idProduct").read_text().strip()) in IDS_CORAL:
                return True
        except OSError:
            pass
    return False


def estado_video(url: str = VIDEO_URL) -> dict:
    """/estado del servicio de video; {} si no está corriendo."""
    try:
        with urllib.request.urlopen(f"{url}/estado", timeout=0.5) as r:
            return json.loads(r.read())
    except (OSError, ValueError):
        return {}


class EstadoPi:
    def __init__(self) -> None:
        self.ultima_revision = -REVISAR_CADA_S
        self.lento = {"inet": False, "tailscale": False, "coral": False}
        self.video: dict = {}

    def leer(self) -> dict:
        ahora = time.monotonic()
        if ahora - self.ultima_revision >= REVISAR_CADA_S:
            self.ultima_revision = ahora
            self.lento = {"inet": hay_internet(), "tailscale": tailscale_ok(), "coral": hay_coral()}
        self.video = estado_video()
        return {
            "gopro": bool(self.video.get("conectada")),
            "coral": self.lento["coral"],
            "inet": self.lento["inet"],
            "tailscale": self.lento["tailscale"],
            "fps": float(self.video.get("fps") or 0),
            "temp": round(temp_cpu(), 1),
            "det": len(self.video.get("detecciones") or []),
        }
