#!/bin/bash
# Revisión rápida de la Pi antes de una prueba o de la Expo: dice en verde/rojo qué está bien y qué falta.
#
#   ./check.sh
#
# No cambia nada; solo lee. Sale con código 1 si algo importante está mal.
AQUI="$(cd "$(dirname "$0")" && pwd)"
[ -f "$AQUI/.env" ] && { set -a; . "$AQUI/.env"; set +a; }

VERDE=$'\e[32m'; ROJO=$'\e[31m'; AMARILLO=$'\e[33m'; NORMAL=$'\e[0m'
fallas=0
ok()    { echo "  ${VERDE}✔${NORMAL} $1"; }
mal()   { echo "  ${ROJO}✘${NORMAL} $1${2:+  → $2}"; fallas=$((fallas + 1)); }
aviso() { echo "  ${AMARILLO}!${NORMAL} $1${2:+  → $2}"; }

echo "Servicios"
for s in ductobot-receptor ductobot-video; do
    if systemctl is-active --quiet "$s"; then ok "$s"; else mal "$s apagado" "sudo systemctl restart $s; journalctl -u $s -n 30"; fi
done
if systemctl list-unit-files cloudflared.service >/dev/null 2>&1; then
    if systemctl is-active --quiet cloudflared; then ok "cloudflared (ductobot.dev)"; else aviso "cloudflared apagado: ductobot.dev no responde" "sudo systemctl restart cloudflared"; fi
fi

echo "Contenedores"
for c in ductobot-influx ductobot-mysql ductobot-grafana ductobot-web ductobot-adminer; do
    estado=$(docker inspect -f '{{.State.Status}}' "$c" 2>/dev/null)
    if [ "$estado" = running ]; then ok "$c"; else mal "$c: ${estado:-no existe}" "cd $AQUI && docker compose up -d"; fi
done

echo "Energía y temperatura"
if command -v vcgencmd >/dev/null; then
    t=$(vcgencmd get_throttled | cut -d= -f2)
    if [ "$t" = 0x0 ]; then ok "sin bajones de voltaje (throttled=0x0)"
    elif [ $((t & 0x1)) -ne 0 ]; then mal "voltaje bajo AHORA (throttled=$t)" "revisar la LiPo y el buck de la Pi"
    else aviso "hubo un bajón de voltaje desde que prendió (throttled=$t)" "revisar la LiPo; se limpia al reiniciar"; fi
fi
temp=$(( $(cat /sys/class/thermal/thermal_zone0/temp) / 1000 ))
if [ "$temp" -lt 70 ]; then ok "CPU a ${temp} °C"; elif [ "$temp" -lt 80 ]; then aviso "CPU a ${temp} °C" "revisar ventilación"; else mal "CPU a ${temp} °C" "ventilación"; fi
libre=$(df --output=avail -BG / | tail -1 | tr -dc 0-9)
if [ "$libre" -ge 5 ]; then ok "${libre} GB libres en disco"; else mal "solo ${libre} GB libres en disco" "borrar fotos viejas en video/fotos o respaldos"; fi

echo "Dispositivos"
if ls /dev/serial/by-id/*1a86* >/dev/null 2>&1 || lsusb | grep -q 1a86:; then ok "tablet S3 conectada (CH343)"; else mal "no veo la tablet S3 (CH343)" "cable USB de la S3; si es de solo carga, cambiarlo"; fi
if lsusb | grep -qE "1a6e:089a|18d1:9302"; then ok "Coral USB"; else aviso "no veo el Coral" "solo hace falta para el detector"; fi
if curl -s -m 3 -o /dev/null http://10.5.5.9/gp/gpControl/status; then ok "GoPro contesta en 10.5.5.9"
else aviso "la GoPro no contesta" "prenderla; nmcli con up gopro"; fi
video=$(curl -s -m 2 http://127.0.0.1:8090/estado)
if echo "$video" | grep -q '"conectada": true'; then
    ok "video llegando ($(echo "$video" | grep -o '"fps": [0-9.]*' | cut -d' ' -f2) fps, detector $(echo "$video" | grep -o '"detector": "[a-z]*"' | cut -d'"' -f4))"
else aviso "el servicio de video no tiene imagen" "GoPro apagada o sin Wi-Fi"; fi

echo "Datos de la boya"
fila=$(docker exec ductobot-mysql mysql -u"$MYSQL_USER" -p"$MYSQL_PASSWORD" -N -e \
    "SELECT TIMESTAMPDIFF(SECOND, ts, UTC_TIMESTAMP(3)), boya_ok, corrida FROM ductobot.telemetria ORDER BY id DESC LIMIT 1" 2>/dev/null)
if [ -z "$fila" ]; then mal "no hay telemetría en MySQL" "¿receptor corriendo? journalctl -u ductobot-receptor -n 30"
else
    read -r edad boya corrida <<<"$fila"
    if [ "$edad" -gt 10 ]; then mal "la última telemetría tiene ${edad} s" "¿S3 prendida? journalctl -u ductobot-receptor -n 30"
    elif [ "$boya" != 1 ]; then mal "la tablet manda datos pero no oye a la boya" "prender la boya; LED azul = enlace"
    else ok "boya en línea, corrida $corrida"; fi
fi

echo "Red"
if timeout 2 bash -c 'echo > /dev/tcp/1.1.1.1/53' 2>/dev/null; then ok "internet"; else aviso "sin internet" "la web por Tailscale y ductobot.dev no van a abrir"; fi
if tailscale status >/dev/null 2>&1; then ok "Tailscale ($(tailscale ip -4 2>/dev/null))"; else aviso "Tailscale desconectado" "sudo tailscale up"; fi

echo
if [ "$fallas" -eq 0 ]; then echo "${VERDE}Todo listo.${NORMAL}"; else echo "${ROJO}$fallas cosa(s) por arreglar.${NORMAL}"; exit 1; fi
