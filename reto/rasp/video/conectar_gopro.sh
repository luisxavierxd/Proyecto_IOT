#!/bin/bash
# Conecta la Pi a la Wi-Fi de la GoPro por el adaptador USB (wlan0 se queda con internet).
# Lee GOPRO_SSID, GOPRO_PASSWORD y GOPRO_IFACE de ../.env. Se puede repetir sin problema.
#
# Primera vez con una GoPro Hero 4 recién reseteada (red GPxxxxxxxx, clave "goprohero"): la cámara apaga
# su Wi-Fi a los 3 min si no se "empareja". Se evita poniéndole nombre y clave propios, desde la Pi:
#   curl "http://10.5.5.9/gp/gpControl/command/wireless/ap/ssid?ssid=ductobot-gopro&pw=<clave-de-8+-caracteres>"
# y luego en la cámara: Wireless → GoPro App (no "Pair").
set -e
AQUI="$(cd "$(dirname "$0")" && pwd)"
set -a; . "$AQUI/../.env"; set +a
[ -n "$GOPRO_SSID" ] && [ -n "$GOPRO_PASSWORD" ] || { echo "Falta GOPRO_SSID / GOPRO_PASSWORD en .env"; exit 1; }

IFACE="${GOPRO_IFACE:-$(nmcli -t -f DEVICE,TYPE dev | awk -F: '$2=="wifi" && $1!="wlan0" && $1!~/^p2p/ {print $1; exit}')}"
[ -n "$IFACE" ] || { echo "No hay un segundo adaptador Wi-Fi para la GoPro"; exit 1; }

sudo nmcli con delete gopro >/dev/null 2>&1 || true
sudo nmcli con add type wifi ifname "$IFACE" con-name gopro ssid "$GOPRO_SSID" \
    wifi-sec.key-mgmt wpa-psk wifi-sec.psk "$GOPRO_PASSWORD" \
    ipv4.never-default yes ipv4.ignore-auto-dns yes ipv6.method disabled \
    connection.autoconnect yes connection.autoconnect-retries 0 >/dev/null   # reintentar siempre (si la cámara se reinicia)
echo ">> Conexión 'gopro' en $IFACE ($GOPRO_SSID); se conecta sola cuando la cámara tiene el Wi-Fi prendido"
sudo nmcli con up gopro >/dev/null 2>&1 && echo ">> conectada" || echo ">> la cámara no está visible ahora (prender Wireless → GoPro App)"
