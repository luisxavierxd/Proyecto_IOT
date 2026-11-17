#!/bin/bash
# Guarda cuadros de la GoPro para el dataset de fugas (IA-1): uno cada INTERVALO segundos mientras corre.
# Correrlo en la Pi durante los recorridos del banco, con fugas abiertas y cerradas y con distintas luces.
#
#   ./capturar_dataset.sh                    # a ~/dataset-fugas/AAAAMMDD-HHMMSS/, un cuadro cada 0.5 s
#   INTERVALO=1 ./capturar_dataset.sh fugas-abiertas
#
# Si el detector ya tiene modelo, dibuja sus cajas en el cuadro: apagar Detección en la tablet mientras se captura.
# Ctrl+C para terminar. Después: copiar la carpeta a la laptop (scp -r iot@pi5-iot:dataset-fugas .),
# borrar los cuadros repetidos o vacíos y etiquetar las fugas (Label Studio o Roboflow).
INTERVALO="${INTERVALO:-0.5}"
CARPETA="$HOME/dataset-fugas/$(date +%Y%m%d-%H%M%S)${1:+-$1}"
mkdir -p "$CARPETA"
echo ">> Guardando en $CARPETA cada $INTERVALO s (Ctrl+C para terminar)"
n=0
anterior=""
while true; do
    archivo="$CARPETA/$(date +%H%M%S-%3N).jpg"
    if curl -s -f -m 2 -o "$archivo" http://127.0.0.1:8090/snapshot.jpg; then
        suma=$(md5sum "$archivo" | cut -d' ' -f1)
        if [ "$suma" = "$anterior" ]; then
            rm -f "$archivo"   # mismo cuadro que el anterior (el video no avanzó)
        else
            anterior=$suma
            n=$((n + 1))
            [ $((n % 20)) -eq 0 ] && echo "   $n cuadros"
        fi
    else
        rm -f "$archivo"
        echo "   sin video (¿GoPro prendida?)"
        sleep 2
    fi
    sleep "$INTERVALO"
done
