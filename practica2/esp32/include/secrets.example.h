#pragma once
// Copia este archivo a secrets.h y llena tus datos (secrets.h no se sube al repo).

// ── Wi-Fi ── La boya y la Raspberry tienen que estar en la MISMA red.
#define WIFI_SSID     "Tec"
#define WIFI_PASSWORD "xxxxxxxx"
// Solo para redes empresariales (WPA2-Enterprise, como "Tec"). En una red normal (casa, hotspot) borrar estas dos.
#define WIFI_IDENTITY "A0xxxxxxx"
#define WIFI_USERNAME "A0xxxxxxx"

// ── MQTT ── IP de la Raspberry en esa red (en la Pi: hostname -I, la primera)
#define MQTT_HOST "10.43.95.165"
#define MQTT_PORT 1883
