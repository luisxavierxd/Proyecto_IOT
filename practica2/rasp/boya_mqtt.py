"""Práctica 2 - Raspberry Pi: recibe los sensores de la boya por MQTT y controla su LED.

El broker es el Mosquitto de esta misma Pi (localhost:1883). Este programa:

  - Se suscribe a boya/# e imprime lo que llega: sensores, estado de la boya (online/offline por su
    last will) y cómo quedó el LED.
  - Tiene su propio last will en rasp/estado: si este programa muere, la boya se entera.
  - Manda estados al LED integrado de la boya (GPIO2) en boya/led, de dos formas:
      manual : se escriben en la terminal  (prender / apagar / parpadear)
      auto   : el análisis de los sensores decide (normal = apagado, alerta = parpadear, peligro = prender)

Comandos en la terminal:
  prender | apagar | parpadear     manda ese estado al LED (y pasa a modo manual)
  auto | manual                    activa / desactiva el análisis automático
  ver                              muestra u oculta cada lectura de sensores
  estado                           resumen: conexión, boya, LED, última lectura
  ayuda | salir
"""
import json
import os
import threading
import time

import paho.mqtt.client as mqtt

BROKER = os.environ.get("MQTT_HOST", "localhost")
PUERTO = int(os.environ.get("MQTT_PORT", "1883"))

T_ESTADO_BOYA = "boya/estado"
T_SENSORES = "boya/sensores"
T_LED = "boya/led"
T_LED_ESTADO = "boya/led/estado"
T_RASP = "rasp/estado"

# Umbrales del análisis automático
TDS_ALERTA, TDS_PELIGRO = 500, 900      # ppm
INCL_ALERTA, INCL_PELIGRO = 20, 45      # grados respecto a la vertical
ACCION = {"normal": "apagar", "alerta": "parpadear", "peligro": "prender"}

modo_auto = True
ver_sensores = True
estado_auto = None          # último estado que mandó el análisis
ultima = {}                 # última lectura de sensores
ultima_hora = 0.0
boya = "desconocido"
led = "desconocido"
lock = threading.Lock()


def hora():
    return time.strftime("%H:%M:%S")


def log(txt):
    print(f"[{hora()}] {txt}", flush=True)


# ── Análisis ────────────────────────────────────────────────────────────────
def analizar(d):
    """Regresa (estado, motivo) a partir de una lectura de la boya."""
    motivos_peligro, motivos_alerta = [], []
    if d.get("tds_ok"):
        tds = d.get("tds", 0)
        if tds > TDS_PELIGRO:
            motivos_peligro.append(f"TDS {tds:.0f} ppm > {TDS_PELIGRO}")
        elif tds > TDS_ALERTA:
            motivos_alerta.append(f"TDS {tds:.0f} ppm > {TDS_ALERTA}")
    if d.get("imu_ok"):
        incl = d.get("inclinacion", 0)
        if incl > INCL_PELIGRO:
            motivos_peligro.append(f"inclinacion {incl:.0f}° > {INCL_PELIGRO}")
        elif incl > INCL_ALERTA:
            motivos_alerta.append(f"inclinacion {incl:.0f}° > {INCL_ALERTA}")
    if motivos_peligro:
        return "peligro", ", ".join(motivos_peligro)
    if motivos_alerta:
        return "alerta", ", ".join(motivos_alerta)
    return "normal", "valores dentro de rango"


def mandar_led(cliente, accion, origen):
    info = cliente.publish(T_LED, accion, qos=1)
    ok = info.rc == mqtt.MQTT_ERR_SUCCESS
    log(f"[MQTT] -> {T_LED}: {accion}  ({origen}){'' if ok else '  FALLO: ' + mqtt.error_string(info.rc)}")


# ── Callbacks de MQTT ───────────────────────────────────────────────────────
def al_conectar(cliente, _userdata, _flags, reason_code, _props):
    if reason_code.is_failure:
        log(f"[MQTT] el broker rechazo la conexion: {reason_code}")
        return
    log(f"[MQTT] conectado a {BROKER}:{PUERTO}. Last will: {T_RASP} = offline (retenido)")
    cliente.publish(T_RASP, "online", qos=1, retain=True)
    cliente.subscribe("boya/#", qos=1)
    log(f"[MQTT] -> {T_RASP}: online  | suscrito a boya/#")


def al_desconectar(_cliente, _userdata, _flags, reason_code, _props):
    log(f"[MQTT] desconectado del broker: {reason_code}  (paho reintenta solo)")


def al_recibir(cliente, _userdata, msg):
    global boya, led, ultima, ultima_hora, estado_auto
    txt = msg.payload.decode(errors="replace")
    if msg.topic == T_ESTADO_BOYA:
        boya = txt
        if txt == "offline":
            log(f"[MQTT] <- {msg.topic}: offline   <<< LAST WILL: la boya se cayo sin despedirse")
        else:
            log(f"[MQTT] <- {msg.topic}: {txt}{'  (retenido)' if msg.retain else ''}")
        if txt == "online":
            estado_auto = None      # que el análisis vuelva a mandar su estado a la boya recién conectada
    elif msg.topic == T_LED_ESTADO:
        led = txt
        log(f"[LED ] la boya confirma: LED {txt}")
    elif msg.topic == T_SENSORES:
        try:
            d = json.loads(txt)
        except json.JSONDecodeError:
            log(f"[MQTT] JSON invalido: {txt}")
            return
        with lock:
            ultima, ultima_hora = d, time.time()
        if ver_sensores:
            tds = f"{d['tds']:.0f} ppm" if d.get("tds_ok") else "--"
            imu = f"incl {d['inclinacion']:.0f}° a=({d['ax']:.2f},{d['ay']:.2f},{d['az']:.2f}) g" if d.get("imu_ok") else "imu --"
            rumbo = f"rumbo {d['rumbo']:.0f}°" if d.get("mag_ok") else "rumbo --"
            log(f"[BOYA] #{d.get('seq')}  TDS {tds}  {imu}  {rumbo}  RSSI {d.get('rssi')} dBm  LED {d.get('led')}")
        if modo_auto:
            estado, motivo = analizar(d)
            if estado != estado_auto:
                estado_auto = estado
                log(f"[AUTO] estado {estado.upper()}: {motivo}")
                mandar_led(cliente, ACCION[estado], f"auto: {estado}")
    elif msg.topic != T_LED:   # boya/led es lo que mandamos nosotros
        log(f"[MQTT] <- {msg.topic}: {txt}")


# ── Terminal ────────────────────────────────────────────────────────────────
def resumen(cliente):
    print(f"  broker   : {BROKER}:{PUERTO}  {'CONECTADO' if cliente.is_connected() else 'DESCONECTADO'}")
    print(f"  boya     : {boya}")
    print(f"  LED      : {led}")
    print(f"  modo     : {'auto (analisis)' if modo_auto else 'manual (terminal)'}  ultimo estado auto: {estado_auto}")
    with lock:
        if ultima:
            print(f"  lectura  : hace {time.time() - ultima_hora:.0f} s  {json.dumps(ultima)}")
        else:
            print("  lectura  : todavia no llega ninguna")


def main():
    global modo_auto, ver_sensores, estado_auto
    cliente = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id="rasp-practica2")
    cliente.will_set(T_RASP, "offline", qos=1, retain=True)
    cliente.on_connect = al_conectar
    cliente.on_disconnect = al_desconectar
    cliente.on_message = al_recibir
    cliente.reconnect_delay_set(1, 10)
    log(f"[MQTT] conectando a {BROKER}:{PUERTO} ...")
    cliente.connect_async(BROKER, PUERTO, keepalive=10)
    cliente.loop_start()
    print(__doc__.split("Comandos en la terminal:")[1])

    try:
        while True:
            try:
                cmd = input().strip().lower()
            except EOFError:        # sin terminal (servicio): solo modo auto
                while True:
                    time.sleep(3600)
            if cmd in ("prender", "apagar", "parpadear", "on", "off", "1", "0"):
                modo_auto = False
                mandar_led(cliente, cmd, "manual")
            elif cmd == "auto":
                modo_auto, estado_auto = True, None
                log("[AUTO] analisis activado: el LED lo decide el TDS y la inclinacion")
            elif cmd == "manual":
                modo_auto = False
                log("[AUTO] analisis desactivado: el LED lo controlas tu")
            elif cmd == "ver":
                ver_sensores = not ver_sensores
                log(f"lecturas {'visibles' if ver_sensores else 'ocultas'}")
            elif cmd == "estado":
                resumen(cliente)
            elif cmd == "salir":
                break
            elif cmd:
                print("comandos: prender | apagar | parpadear | auto | manual | ver | estado | salir")
    except KeyboardInterrupt:
        pass
    # Salida limpia: se avisa a mano que la Pi se va (el last will solo sale si el programa muere)
    cliente.publish(T_RASP, "offline", qos=1, retain=True).wait_for_publish(2)
    cliente.disconnect()
    cliente.loop_stop()
    log("[MQTT] desconectado")


if __name__ == "__main__":
    main()
