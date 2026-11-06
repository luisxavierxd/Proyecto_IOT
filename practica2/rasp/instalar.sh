#!/usr/bin/env bash
# Práctica 2 — instala Mosquitto y el entorno de Python en la Raspberry. Se puede repetir.
# Uso (en la Pi, dentro de practica2/rasp):  ./instalar.sh
set -euo pipefail
cd "$(dirname "$0")"

sudo apt-get update -qq
sudo apt-get install -y mosquitto mosquitto-clients python3-venv

sudo cp mosquitto/practica2.conf /etc/mosquitto/conf.d/practica2.conf
sudo systemctl enable mosquitto
sudo systemctl restart mosquitto

python3 -m venv .venv
.venv/bin/pip install -q -r requirements.txt

echo
systemctl --no-pager --lines=0 status mosquitto
echo
echo "Listo. IP de la Pi para secrets.h de la boya: $(hostname -I | awk '{print $1}')"
echo "Correr:  .venv/bin/python boya_mqtt.py"
