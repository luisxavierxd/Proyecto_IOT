#!/bin/bash
# Instala Ductobot en la Pi: levanta el stack de Docker y deja el receptor como servicio de systemd.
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

echo ">> Stack de Docker (InfluxDB, MySQL, Grafana, Adminer, Web)"
docker compose up -d --build

echo ">> Servicio ductobot-receptor"
sed -e "s|__USUARIO__|$USER|g" -e "s|__RASP__|$AQUI|g" ductobot-receptor.service \
    | sudo tee /etc/systemd/system/ductobot-receptor.service > /dev/null
sudo systemctl daemon-reload
sudo systemctl enable --now ductobot-receptor
sudo systemctl restart ductobot-receptor

IP=$(hostname -I | awk '{print $1}')
echo
echo "Listo:"
echo "  Web      http://$IP:8088  (dashboard de Ductobot)"
echo "  Grafana  http://$IP:3001  (admin / GF_PASSWORD)"
echo "  InfluxDB http://$IP:8087  (admin / INFLUX_PASSWORD)"
echo "  Adminer  http://$IP:8081  (servidor mysql, usuario MYSQL_USER)"
echo "  Log del receptor:  journalctl -u ductobot-receptor -f"
