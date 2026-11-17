#!/bin/bash
# Respaldo de Ductobot: MySQL (mysqldump), InfluxDB (influx backup) y las fotos de las fugas.
# Lo corre todos los días el timer ductobot-respaldo (lo instala instalar.sh); también se puede correr a mano.
#
#   ./respaldar.sh                    # a ~/respaldos-ductobot/AAAAMMDD-HHMMSS/
#   DESTINO=/media/usb ./respaldar.sh # a una USB
#
# Se quedan los últimos MANTENER respaldos (7 por defecto); los más viejos se borran.
# Para restaurar: ./restaurar.sh <carpeta del respaldo>
set -euo pipefail
AQUI="$(cd "$(dirname "$0")" && pwd)"
set -a; . "$AQUI/.env"; set +a
DESTINO="${DESTINO:-$HOME/respaldos-ductobot}"
MANTENER="${MANTENER:-7}"
CARPETA="$DESTINO/$(date +%Y%m%d-%H%M%S)"
mkdir -p "$CARPETA"

echo ">> MySQL"
docker exec ductobot-mysql mysqldump -uroot -p"$MYSQL_ROOT_PASSWORD" --single-transaction --routines \
    --databases ductobot 2>/dev/null | gzip > "$CARPETA/mysql-ductobot.sql.gz"

echo ">> InfluxDB"
docker exec ductobot-influx rm -rf /tmp/respaldo
docker exec ductobot-influx influx backup /tmp/respaldo -t "$INFLUX_TOKEN" >/dev/null
docker cp -q ductobot-influx:/tmp/respaldo "$CARPETA/influx"
docker exec ductobot-influx rm -rf /tmp/respaldo

echo ">> Fotos"
tar -czf "$CARPETA/fotos.tar.gz" -C "$AQUI/video" fotos 2>/dev/null || echo "   (sin fotos)"

du -sh "$CARPETA" | awk '{print ">> Listo: " $2 " (" $1 ")"}'

# Borrar los más viejos
ls -1d "$DESTINO"/2*/ 2>/dev/null | sort | head -n -"$MANTENER" | while read -r viejo; do
    echo ">> Borro el respaldo viejo $viejo"
    rm -rf "$viejo"
done
