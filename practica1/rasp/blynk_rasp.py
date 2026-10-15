"""Practica 2 - Raspberry Pi <-> Blynk <-> ESP32 (HTTP API de Blynk).

Usa el MISMO dispositivo Blynk que la ESP32 (el token solo admite una conexion
de hardware, asi que la Raspberry va por la API HTTP en lugar de la libreria).

  V4  Raspberry -> Blynk/ESP32 : contador cada 2 s
  V5  Blynk -> Raspberry       : switch que prende/apaga el LED en GPIO18
  V1  ESP32/Blynk -> Raspberry : intensidad PWM (0-255) que tambien usa la ESP32
"""
import os
import time

import requests
from gpiozero import PWMLED

TOKEN = os.environ.get("BLYNK_AUTH_TOKEN", "xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx")
HOST = "https://ny3.blynk.cloud/external/api"
LED_PIN = 18          # GPIO18 ── 330 Ω ── LED ── GND
COUNTER_PERIOD = 2.0  # s entre envios del contador
POLL_PERIOD = 0.5     # s entre lecturas de V1/V5

led = PWMLED(LED_PIN)
s = requests.Session()
counter, last_send = 0, 0.0
last_state = None

while True:
    try:
        now = time.time()
        if now - last_send >= COUNTER_PERIOD:
            counter += 1
            s.get(f"{HOST}/update", params={"token": TOKEN, "V4": counter}, timeout=5)
            last_send = now

        # /get con varios pines regresa JSON: {"V1": 128, "V5": 1}
        data = s.get(f"{HOST}/get?token={TOKEN}&V1&V5", timeout=5).json()
        v1 = max(0, min(255, int(float(data.get("V1", 0)))))
        v5 = int(float(data.get("V5", 0)))

        led.value = v1 / 255 if v5 else 0
        state = (v1, v5)
        if state != last_state:
            print(f"V5={v5}  V1={v1}  -> LED GPIO{LED_PIN} {led.value:.0%}  (contador={counter})", flush=True)
            last_state = state
    except (requests.RequestException, ValueError) as e:
        print("Red:", e, flush=True)
    time.sleep(POLL_PERIOD)
