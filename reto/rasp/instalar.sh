#!/bin/bash
# Instala Ductobot en la Pi: levanta el stack de Docker y deja el receptor y el video como servicios de systemd.
# Correr desde la carpeta rasp/ (se puede repetir sin problema):   ./instalar.sh
set -e
AQUI="$(cd "$(dirname "$0")" && pwd)"
cd "$AQUI"

if [ ! -f .env ]; then
    cp .env.example .env
    echo ">> Se creó .env: cambia las contraseñas y vuelve a correr ./instalar.sh"
    exit 1
fi

# Para leer el puerto de la S3 sin sudo
if ! id -nG "$USER" | grep -qw dialout; then
    sudo usermod -aG dialout "$USER"
    echo ">> $USER agregado al grupo dialout"
fi

echo ">> Entorno de Python del receptor"
[ -d receptor/venv ] || python3 -m venv receptor/venv
receptor/venv/bin/pip install -q -r receptor/requirements.txt

echo ">> Video: ffmpeg y entorno de Python"
command -v ffmpeg >/dev/null || sudo apt-get install -y -q ffmpeg
[ -d video/venv ] || python3 -m venv video/venv
video/venv/bin/pip install -q -r video/requirements.txt || echo ">> aviso: falló alguna librería opcional del detector"
# adaptador de la GoPro (TP-Link Archer TX1U Nano): Linux no trae su driver
if lsusb | grep -qE "3625:0110|a69c:5721" && ! modinfo aic8800_fdrv >/dev/null 2>&1; then
    bash video/instalar_tx1u.sh || echo ">> aviso: no se instaló el driver del adaptador (ver video/instalar_tx1u.sh)"
fi
bash video/conectar_gopro.sh || echo ">> aviso: no se configuró la Wi-Fi de la GoPro (ver video/conectar_gopro.sh)"

echo ">> Stack de Docker (InfluxDB, MySQL, Grafana, Adminer, Web)"
docker compose up -d --build

for s in ductobot-receptor ductobot-video ductobot-respaldo; do
    echo ">> Servicio $s"
    sed -e "s|__USUARIO__|$USER|g" -e "s|__RASP__|$AQUI|g" $s.service \
        | sudo tee /etc/systemd/system/$s.service > /dev/null
done
sudo cp ductobot-respaldo.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now ductobot-receptor ductobot-video ductobot-respaldo.timer
sudo systemctl restart ductobot-receptor ductobot-video

# Web y Grafana por HTTPS para toda la tailnet (si Serve está habilitado en la tailnet)
bash publicar_tailscale.sh || echo ">> aviso: no se publicó en Tailscale (habilitar Serve en la consola y correr ./publicar_tailscale.sh)"

IP=$(hostname -I | awk '{print $1}')
echo
echo "Listo:"
echo "  Web      http://$IP:8088  (dashboard de Ductobot)"
echo "  Grafana  http://$IP:3001  (admin / GF_PASSWORD)"
echo "  InfluxDB http://$IP:8087  (admin / INFLUX_PASSWORD)"
echo "  Adminer  http://$IP:8081  (servidor mysql, usuario MYSQL_USER)"
echo "  Video    http://$IP:8090/stream.mjpg  (directo; en la web va en el panel Video)"
echo "  Logs:  journalctl -u ductobot-receptor -f   /   journalctl -u ductobot-video -f"
echo "  Revisión antes de una prueba: ./check.sh    Respaldo diario a las 3:00 (./respaldar.sh a mano)"
