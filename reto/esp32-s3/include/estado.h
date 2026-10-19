#pragma once
// Todo lo que muestra el dashboard vive en esta estructura.
// Los datos de la Pi llegan por enlace_pi.cpp; los de la boya, por ahora, de simulacion.cpp (después, de la boya real por ESP-NOW).
#include <Arduino.h>

struct EstadoSistema {
    // Enlaces
    bool pi_ok = false;          // llega heartbeat de la Pi
    bool boya_ok = false;        // llegan paquetes de la boya

    // Sensores del Ductobot (llegan por la boya)
    float distancia_m = 0;       // recorrida, calculada con acelerómetro + magnetómetro
    float velocidad_ms = 0;      // m/s
    float rumbo_deg = 0;         // brújula: 0 = N, 90 = E
    float tds_ppm = 0;           // sólidos disueltos en el agua
    bool alarma = false;

    // Enlace con la boya
    float rssi = -100;           // dBm
    float perdidas = 0;          // % de paquetes perdidos
    uint32_t seq = 0;            // último número de secuencia
    float ultimo_rx_s = 0;       // segundos desde el último paquete

    // Raspberry Pi
    bool gopro = false, coral = false, internet = false, tailscale = false;
    float fps_inferencia = 0;
    float fps_video = 0;
    float temp_cpu = 0;          // °C
    int detecciones = 0;
    int fugas = 0;               // fugas registradas en esta corrida (las cuenta la Pi)
    float ultima_fuga_m = -1;    // distancia de la última; -1 = ninguna
    uint32_t decode_ms = 0;      // tiempo de decodificar un cuadro de video en la S3
};

extern EstadoSistema estado;

// Simulación de los sensores de la boya (mientras no existe la boya real)
void simulacion_actualizar();

// Enlace con la Pi (enlace_pi.cpp): manda la telemetría y recibe el estado de la Pi
void enlace_pi_actualizar();
void enlace_pi_boton(const char *nombre, bool activo);
