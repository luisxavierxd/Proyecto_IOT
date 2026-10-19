#!/bin/bash
# Publica la web y Grafana para toda la tailnet con HTTPS (tailscale serve, como en ELYOS_ADC).
# Solo la tailnet: no es público (eso sería Funnel). La configuración persiste tras reiniciar.
#   https://<pi>.<tailnet>.ts.net        → web (:8088)
#   https://<pi>.<tailnet>.ts.net:8443   → Grafana (:3001)
# Requisito, una vez, en la consola de Tailscale (dueño de la tailnet): habilitar Serve / HTTPS Certificates.
set -e
AQUI="$(cd "$(dirname "$0")" && pwd)"
cd "$AQUI"

HOST=$(tailscale status --json | python3 -c "import json,sys; print(json.load(sys.stdin)['Self']['DNSName'].rstrip('.'))")
sudo tailscale serve --bg --https=443 http://127.0.0.1:8088 >/dev/null
sudo tailscale serve --bg --https=8443 http://127.0.0.1:3001 >/dev/null

# El botón "Abrir en Grafana" de la web apunta a la dirección HTTPS
if ! grep -q "^GRAFANA_URL=." .env; then
    sed -i "/^GRAFANA_URL=/d" .env
    echo "GRAFANA_URL=https://$HOST:8443" >> .env
    docker compose up -d web
fi

sudo tailscale serve status
echo
echo "Web:     https://$HOST"
echo "Grafana: https://$HOST:8443"
