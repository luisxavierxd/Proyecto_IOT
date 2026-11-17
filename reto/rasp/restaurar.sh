#!/bin/bash
# Restaura un respaldo hecho con respaldar.sh.
#
#   ./restaurar.sh ~/respaldos-ductobot/20261120-030000            # MySQL + InfluxDB + fotos
#   ./restaurar.sh ~/respaldos-ductobot/20261120-030000 --prueba   # solo MySQL, en la base "ductobot_prueba",
#                                                                  # para comprobar que el respaldo sirve sin tocar nada
#
# OJO: sin --prueba REEMPLAZA los datos actuales. Detiene el receptor mientras tanto.
set -euo pipefail
AQUI="$(cd "$(dirname "$0")" && pwd)"
set -a; . "$AQUI/.env"; set +a
CARPETA="${1:?Uso: ./restaurar.sh <carpeta del respaldo> [--prueba]}"
[ -f "$CARPETA/mysql-ductobot.sql.gz" ] || { echo "No hay mysql-ductobot.sql.gz en $CARPETA"; exit 1; }
MYSQL=(docker exec -i ductobot-mysql mysql -uroot -p"$MYSQL_ROOT_PASSWORD")

if [ "${2:-}" = "--prueba" ]; then
    echo ">> Restaurando MySQL en ductobot_prueba"
    "${MYSQL[@]}" -e "DROP DATABASE IF EXISTS ductobot_prueba; CREATE DATABASE ductobot_prueba" 2>/dev/null
    gunzip -c "$CARPETA/mysql-ductobot.sql.gz" | sed -e 's/`ductobot`/`ductobot_prueba`/g' \
        | "${MYSQL[@]}" ductobot_prueba 2>/dev/null
    for t in telemetria fugas eventos estado_pi; do
        echo "   $t: $("${MYSQL[@]}" -N -e "SELECT COUNT(*) FROM ductobot_prueba.$t" 2>/dev/null) filas (actual: $("${MYSQL[@]}" -N -e "SELECT COUNT(*) FROM ductobot.$t" 2>/dev/null))"
    done
    "${MYSQL[@]}" -e "DROP DATABASE ductobot_prueba" 2>/dev/null
    echo ">> El respaldo sirve (se borró ductobot_prueba)"
    exit 0
fi

read -r -p "Esto reemplaza los datos actuales de MySQL e InfluxDB con los de $CARPETA. ¿Seguir? (escribe si) " r
[ "$r" = si ] || exit 1
sudo systemctl stop ductobot-receptor
trap 'sudo systemctl start ductobot-receptor' EXIT

echo ">> MySQL"
gunzip -c "$CARPETA/mysql-ductobot.sql.gz" | "${MYSQL[@]}" 2>/dev/null

echo ">> InfluxDB (bucket ductobot)"
docker exec ductobot-influx influx bucket delete -n ductobot -o "$INFLUX_ORG" -t "$INFLUX_TOKEN" >/dev/null || true
docker cp -q "$CARPETA/influx" ductobot-influx:/tmp/restaurar
docker exec ductobot-influx influx restore /tmp/restaurar --bucket ductobot -t "$INFLUX_TOKEN" >/dev/null
docker exec ductobot-influx rm -rf /tmp/restaurar

if [ -f "$CARPETA/fotos.tar.gz" ]; then
    echo ">> Fotos"
    tar -xzf "$CARPETA/fotos.tar.gz" -C "$AQUI/video"
fi
echo ">> Restaurado"
