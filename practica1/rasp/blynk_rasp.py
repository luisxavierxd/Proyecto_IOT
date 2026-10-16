"""Practica 2 - Raspberry Pi <-> Blynk <-> ESP32 (HTTP API de Blynk).

Usa el MISMO dispositivo Blynk que la ESP32 (el token solo admite una conexion
de hardware, asi que la Raspberry va por la API HTTP en lugar de la libreria).

  V4  Raspberry -> Blynk/ESP32 : contador cada 2 s
  V5  Blynk/ESP32 -> Raspberry : switch de la app o boton de la ESP32, prende/apaga el LED en GPIO18
  V1  ESP32/Blynk -> Raspberry : intensidad PWM (0-255) que tambien usa la ESP32
  V6  Raspberry -> ESP32       : el boton en GPIO14 prende/apaga el LED de la ESP32
"""
import os
import threading
import time

import requests
from gpiozero import Button, PWMLED

TOKEN = os.environ.get("BLYNK_AUTH_TOKEN", "xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx")
HOST = "https://ny3.blynk.cloud/external/api"
LED_PIN = 18          # GPIO18 ── 330 Ω ── LED ── GND
BUTTON_PIN = 14       # GPIO14 ── boton ── GND (pull-up interna)
COUNTER_PERIOD = 2.0  # s entre envios del contador
POLL_PERIOD = 0.5     # s entre lecturas de V1/V5/V6

led = PWMLED(LED_PIN)
button = Button(BUTTON_PIN, pull_up=True, bounce_time=0.05)
s = requests.Session()
counter, last_send = 0, 0.0
last_state = None
v6 = 1                # estado del LED de la ESP32 (lo actualiza el polling)
last_toggle = 0.0     # tras presionar, ignorar un poll viejo de V6 que lo revertiria
lock = threading.Lock()


def toggle_esp_led():
    global v6, last_toggle
    with lock:
        v6 = 0 if v6 else 1
        last_toggle = time.time()
        new = v6
    try:
        requests.get(f"{HOST}/update", params={"token": TOKEN, "V6": new}, timeout=5)
        print(f"Boton GPIO{BUTTON_PIN} -> V6={new} (LED ESP32 {'ON' if new else 'OFF'})", flush=True)
    except requests.RequestException as e:
        print("Red:", e, flush=True)


button.when_pressed = toggle_esp_led

while True:
    try:
        now = time.time()
        if now - last_send >= COUNTER_PERIOD:
            counter += 1
            s.get(f"{HOST}/update", params={"token": TOKEN, "V4": counter}, timeout=5)
            last_send = now

        # /get con varios pines regresa JSON: {"V1": 128, "V5": 1, "V6": 1}
        data = s.get(f"{HOST}/get?token={TOKEN}&V1&V5&V6", timeout=5).json()
        v1 = max(0, min(255, int(float(data.get("V1", 0)))))
        v5 = int(float(data.get("V5", 0)))
        with lock:
            if time.time() - last_toggle > 2:
                v6 = int(float(data.get("V6", v6)))

        led.value = v1 / 255 if v5 else 0
        state = (v1, v5)
        if state != last_state:
            print(f"V5={v5}  V1={v1}  -> LED GPIO{LED_PIN} {led.value:.0%}  (contador={counter})", flush=True)
            last_state = state
    except (requests.RequestException, ValueError) as e:
        print("Red:", e, flush=True)
    time.sleep(POLL_PERIOD)
