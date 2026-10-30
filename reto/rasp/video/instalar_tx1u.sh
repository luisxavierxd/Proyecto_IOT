#!/bin/bash
# Driver del adaptador Wi-Fi de la GoPro: TP-Link Archer TX1U Nano (AX300, chip AICSemi AIC8800DW,
# USB 3625:0110). Linux no lo trae. Se usa shenmintao/aic8800d80 (misma base que el driver de TP-Link
# y BrosTrend, con el ID del TX1U ya agregado), fijado a un commit, con DKMS: se recompila solo al
# actualizar el kernel. Se puede repetir sin problema.
#
# Ni ese driver ni el de radxa-pkg/aic8800 arrancan el chip del TX1U tal cual (es la variante «MCU»
# del AIC8800DC/DW: el firmware no contesta y la probe falla con err_lmac_reqs, radxa-pkg/aic8800#116).
# Se compila con aic8800dc-mcu.patch, el arreglo de radxa-pkg/aic8800#115. Este script también quita
# la instalación de radxa si la encuentra.
#
# El adaptador arranca como «memoria USB» (a69c:5721, el CD con el driver de Windows); la regla de
# udev del driver lo expulsa y aparece la Wi-Fi. Al terminar: bash video/conectar_gopro.sh
set -e
AQUI="$(cd "$(dirname "$0")" && pwd)"
COMMIT="4536a96e48f427c8833324d891115bfed45b4055"   # shenmintao/aic8800d80, 2026-10-28
VER="1.0.0"             # PACKAGE_VERSION de su dkms.conf
SRC="/usr/src/aic8800-$VER"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo ">> Paquetes para compilar módulos"
sudo DEBIAN_FRONTEND=noninteractive apt-get -o DPkg::Lock::Timeout=600 install -y -qq \
    "linux-headers-$(uname -r)" linux-headers-raspi dkms patch eject usb-modeswitch >/dev/null

echo ">> Quitando el driver de radxa (si estaba)"
sudo modprobe -r aic8800_fdrv_usb aic_load_fw_usb 2>/dev/null || true
sudo rmmod aic8800_fdrv aic_load_fw 2>/dev/null || true
for v in $(dkms status 2>/dev/null | awk -F'[/,]' '/^aic8800-usb/ {print $2}'); do
    sudo dkms remove "aic8800-usb/$v" --all >/dev/null 2>&1 || true
done
sudo rm -rf /usr/src/aic8800-usb-* /etc/udev/rules.d/70-tx1u-nano.rules
dpkg -s aic8800-firmware >/dev/null 2>&1 && sudo DEBIAN_FRONTEND=noninteractive apt-get -o DPkg::Lock::Timeout=600 purge -y -qq aic8800-firmware >/dev/null

echo ">> Bajando el driver ($COMMIT)"
curl -fsSL "https://github.com/shenmintao/aic8800d80/archive/$COMMIT.tar.gz" | tar -xz -C "$TMP"
D="$(echo "$TMP"/aic8800d80-*)"
grep -q "USB_PRODUCT_ID_TENDA_TX1U_NANO  0x0110" "$D/drivers/aic8800/aic8800_fdrv/aicwf_usb.h" \
    || { echo "Esta versión del driver no trae el ID del TX1U"; exit 1; }
echo ">> Parche de la variante MCU del chip"
patch -d "$D" -p1 --forward --quiet < "$AQUI/aic8800dc-mcu.patch"

echo ">> Firmware y regla de udev"
sudo rm -rf /lib/firmware/aic8800*
for f in "$D"/fw/*/; do sudo cp -r "$f" "/lib/firmware/$(basename "$f")"; done
sudo cp "$D/aic.rules" /etc/udev/rules.d/aic.rules
sudo udevadm control --reload-rules

echo ">> Compilando con DKMS (tarda unos minutos)"
sudo dkms remove "aic8800/$VER" --all >/dev/null 2>&1 || true
sudo rm -rf "$SRC"
sudo cp -r "$D" "$SRC"
sudo dkms add -m aic8800 -v "$VER" >/dev/null
sudo dkms install -m aic8800 -v "$VER"

echo ">> Cargando el driver"
# si el adaptador sigue como memoria USB, expulsarlo ahora (después lo hace la regla de udev)
for d in /dev/disk/by-id/usb-AIC*; do [ -e "$d" ] && sudo eject "$d" 2>/dev/null || true; done
sudo modprobe aic8800_fdrv
sleep 8
IFACE="$(nmcli -t -f DEVICE,TYPE dev | awk -F: '$2=="wifi" && $1!="wlan0" && $1!~/^p2p/ {print $1; exit}')"
if [ -z "$IFACE" ]; then
    echo "No apareció la interfaz. Desconecta y vuelve a conectar el adaptador; si sigue sin aparecer:"
    echo "  sudo dmesg | grep -i aic | tail -30"
    exit 1
fi
echo ">> Listo: adaptador en $IFACE. Ahora: bash video/conectar_gopro.sh"
