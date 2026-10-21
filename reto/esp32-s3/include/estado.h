#pragma once
// Todo lo que muestra el dashboard vive en esta estructura.
// Los datos de la Pi llegan por enlace_pi.cpp y los de la boya por ESP-NOW (enlace_boya.cpp).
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
    bool luz = false;            // luz de la cámara de la boya
    uint8_t simulado = 0;        // bits SIM_* de paquete_boya.h: valores que la boya todavía simula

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

// Simulación de la boya dentro de la S3 (USAR_SIMULACION en main.cpp), para probar la pantalla sin boya
void simulacion_actualizar();

// Enlace con la boya por ESP-NOW (enlace_boya.cpp)
void enlace_boya_iniciar();
void enlace_boya_actualizar();
void enlace_boya_luz(bool prender);
void enlace_boya_reiniciar_distancia();

// Enlace con la Pi (enlace_pi.cpp): manda la telemetría y recibe el estado de la Pi y el video.
// 2 Mbaud: el CH343 y la S3 lo aguantan y hace falta para el video. Tiene que coincidir con BAUDIOS en rasp/.env
#define BAUDIOS_PI 2000000
void enlace_pi_actualizar();
void enlace_pi_boton(const char *nombre, bool activo);

// Video de la GoPro en la pantalla (video.cpp): los cuadros JPEG llegan de la Pi por enlace_pi.cpp
bool video_cuadro(const uint8_t *jpeg, size_t n);
void video_revisar();   // calcula los fps y detecta cuando deja de llegar video
