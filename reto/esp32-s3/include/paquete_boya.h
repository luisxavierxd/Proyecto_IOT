#pragma once
// Mensajes ESP-NOW entre la boya y la tablet (S3).
// ESTE ARCHIVO ESTÁ COPIADO IGUAL en reto/esp32/include y reto/esp32-s3/include: si se cambia uno, cambiar el otro.
//
// - La boya manda un PaqueteBoya cada 500 ms por broadcast (a FF:FF:FF:FF:FF:FF): no hace falta configurar MACs.
// - La tablet aprende la MAC de la boya del primer paquete y le contesta con ComandoBoya (luz, reiniciar distancia).
// - La tablet le manda CMD_LATIDO cada segundo: así la boya sabe que la oyen (prende su LED de enlace).
// - Los dos usan el canal fijo CANAL_ESPNOW y no se conectan a ningún Wi-Fi.
#include <stdint.h>

#define CANAL_ESPNOW 1
#define MAGIA_DUCTOBOT 0x54435544u   // "DUCT" en little endian: descarta paquetes ESP-NOW de otros equipos
#define VERSION_PAQUETE 1

// Bits de PaqueteBoya::simulado: qué valores son de mentira porque el sensor todavía no está conectado
#define SIM_MOVIMIENTO 0x01   // distancia, velocidad y rumbo (falta la IMU)
#define SIM_TDS 0x02          // TDS (falta la sonda)

struct __attribute__((packed)) PaqueteBoya {
    uint32_t magia;           // MAGIA_DUCTOBOT
    uint8_t version;          // VERSION_PAQUETE
    uint8_t simulado;         // bits SIM_*
    uint8_t alarma;           // 1 = TDS arriba del umbral
    uint8_t luz;              // 1 = luz prendida
    uint32_t seq;             // sube de 1 en 1: los huecos son paquetes perdidos
    uint32_t uptime_ms;       // millis() de la boya
    float distancia_m;        // recorrida desde el arranque o el último reinicio
    float velocidad_ms;
    float rumbo_deg;          // 0 = N, 90 = E
    float tds_ppm;
    float temp_agua_c;        // NAN si no hay sensor
};

enum TipoComando : uint8_t { CMD_LUZ = 1, CMD_REINICIAR_DISTANCIA = 2, CMD_LATIDO = 3 };

struct __attribute__((packed)) ComandoBoya {
    uint32_t magia;           // MAGIA_DUCTOBOT
    uint8_t tipo;             // TipoComando
    uint8_t valor;            // CMD_LUZ: 1 = prender, 0 = apagar
};
