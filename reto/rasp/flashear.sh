#!/bin/bash
# Compila y flashea la S3 desde la Pi, por el USB del CH343.
# El receptor se detiene mientras tanto (dos programas no pueden usar el mismo puerto) y se vuelve a prender al final.
#
#   ./flashear.sh                  # flashea ../esp32-s3
#   ./flashear.sh ruta/proyecto    # otro proyecto de PlatformIO
#   PUERTO=/dev/ttyACM0 ./flashear.sh
#
# La primera vez instala PlatformIO en ../pio-venv y descarga el compilador (tarda varios minutos).
set -e
AQUI="$(cd "$(dirname "$0")" && pwd)"
PROYECTO="$(cd "${1:-$AQUI/../esp32-s3}" && pwd)"
PIO_VENV="$AQUI/../pio-venv"

if [ ! -x "$PIO_VENV/bin/pio" ]; then
    echo ">> Instalando PlatformIO en $PIO_VENV"
    python3 -m venv "$PIO_VENV"
    "$PIO_VENV/bin/pip" install -q platformio
fi

if [ -z "$PUERTO" ]; then
    PUERTO=$("$PIO_VENV/bin/python" -c "
from serial.tools import list_ports
print(next((p.device for p in list_ports.comports() if p.vid == 0x1A86), ''))")
fi
[ -n "$PUERTO" ] || { echo "No encuentro el CH343 (USB 1a86). ¿Está conectada la S3?"; exit 1; }
echo ">> Proyecto $PROYECTO, puerto $PUERTO"

if systemctl is-active --quiet ductobot-receptor; then
    sudo systemctl stop ductobot-receptor
    trap 'sudo systemctl start ductobot-receptor; echo ">> receptor prendido otra vez"' EXIT
fi

"$PIO_VENV/bin/pio" run -d "$PROYECTO" -t upload --upload-port "$PUERTO"
