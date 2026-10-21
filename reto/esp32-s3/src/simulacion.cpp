// Boya falsa dentro de la S3, para probar la pantalla sin la boya (USAR_SIMULACION 1 en main.cpp). Ciclo de 60 s:
//   la boya avanza ~0.3 m/s desde 0 m, pasa por una zona de TDS alto entre 6 y 9 m (alarma arriba de 900 ppm)
//   y la boya deja de responder a los 40-44 s (se pierde el enlace ESP-NOW).
// Los datos de la Pi no se simulan: llegan de la Pi real (enlace_pi.cpp).
#include "estado.h"

EstadoSistema estado;

void simulacion_actualizar()
{
    static uint32_t anterior = 0;
    uint32_t ahora = millis();
    float dt = (ahora - anterior) / 1000.0f;
    anterior = ahora;
    float t = (ahora % 60000) / 1000.0f;

    estado.boya_ok = !(t >= 40 && t < 44);

    // Recorrido
    if (t < 1) estado.distancia_m = 0;   // empieza otra vuelta
    estado.velocidad_ms = estado.boya_ok ? 0.3f + 0.08f * sinf(ahora / 2500.0f) : 0;
    estado.distancia_m += estado.velocidad_ms * dt;
    estado.rumbo_deg = fmodf(90 + 35 * sinf(ahora / 7000.0f) + 360, 360);

    // TDS: agua normal ~250 ppm con una zona sucia a los 6-9 m
    float d = estado.distancia_m;
    float tds = 250 + 40 * sinf(d * 0.8f) + random(-15, 15);
    if (d > 6 && d < 9) tds += 750 * sinf((d - 6) / 3 * PI);
    estado.tds_ppm = tds;
    estado.alarma = tds > 900;

    // Enlace con la boya
    if (estado.rssi < -99) estado.rssi = -62;
    estado.rssi += random(-50, 50) / 25.0f;
    estado.rssi = constrain(estado.rssi, -95, -40);
    estado.ultimo_rx_s = estado.boya_ok ? random(0, 5) / 10.0f : t - 40;
    if (estado.boya_ok) estado.seq = ahora / 500;
    estado.perdidas = 0.3f + (estado.rssi < -80 ? 4.0f : 0);
}
