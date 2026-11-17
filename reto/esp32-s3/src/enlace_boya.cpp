// Enlace con la boya por ESP-NOW (ver paquete_boya.h).
// La S3 no se conecta a ningún Wi-Fi: solo escucha en CANAL_ESPNOW los paquetes que la boya manda por broadcast.
// La MAC de la boya se aprende del primer paquete; con ella se le mandan los comandos (luz, reiniciar distancia)
// y un latido cada segundo para que la boya prenda su LED de enlace.
#include <WiFi.h>
#include <esp_now.h>
#include <esp_wifi.h>
#include "estado.h"
#include "paquete_boya.h"

#define TIMEOUT_BOYA_MS 2000
#define LATIDO_MS 1000

static portMUX_TYPE candado = portMUX_INITIALIZER_UNLOCKED;
static PaqueteBoya recibido;
static int rssi_recibido = 0;
static volatile bool hay_paquete = false;
static uint8_t mac_boya[6], mac_recibida[6];
static bool conozco_boya = false;
static uint32_t ultimo_rx = 0, ultimo_latido = 0;
static void mandar(TipoComando tipo, uint8_t valor);
static bool hubo_boya = false;

// Corre en la tarea del Wi-Fi: solo copia el paquete; el loop lo procesa
static void al_recibir(const esp_now_recv_info_t *info, const uint8_t *datos, int len)
{
    if (len != sizeof(PaqueteBoya)) return;
    const PaqueteBoya *p = (const PaqueteBoya *)datos;
    if (p->magia != MAGIA_DUCTOBOT || p->version != VERSION_PAQUETE) return;
    portENTER_CRITICAL(&candado);
    memcpy(&recibido, datos, sizeof recibido);
    rssi_recibido = info->rx_ctrl ? info->rx_ctrl->rssi : 0;
    memcpy(mac_recibida, info->src_addr, 6);
    hay_paquete = true;
    portEXIT_CRITICAL(&candado);
}

void enlace_boya_iniciar()
{
    WiFi.mode(WIFI_STA);
    WiFi.disconnect();
    esp_wifi_set_channel(CANAL_ESPNOW, WIFI_SECOND_CHAN_NONE);
    if (esp_now_init() != ESP_OK) {
        Serial.println("espnow: no inicio");
        return;
    }
    esp_now_register_recv_cb(al_recibir);
    uint8_t mac[6];
    esp_wifi_get_mac(WIFI_IF_STA, mac);
    Serial.printf("espnow: escuchando a la boya en canal %d (MAC de la tablet %02X:%02X:%02X:%02X:%02X:%02X)\n",
                  CANAL_ESPNOW, mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]);
}

void enlace_boya_actualizar()
{
    if (hay_paquete) {
        PaqueteBoya p;
        int rssi;
        uint8_t mac[6];
        portENTER_CRITICAL(&candado);
        p = recibido;
        rssi = rssi_recibido;
        memcpy(mac, mac_recibida, 6);
        hay_paquete = false;
        portEXIT_CRITICAL(&candado);

        // Si cambian la boya (otra placa = otra MAC), se sigue a la que esté transmitiendo
        if (!conozco_boya || memcmp(mac, mac_boya, 6) != 0) {
            if (conozco_boya) esp_now_del_peer(mac_boya);
            memcpy(mac_boya, mac, 6);
            hubo_boya = false;   // seq empieza de nuevo: no contar pérdidas contra la boya anterior
            conozco_boya = true;
            esp_now_peer_info_t peer = {};
            memcpy(peer.peer_addr, mac_boya, 6);
            peer.channel = CANAL_ESPNOW;
            peer.ifidx = WIFI_IF_STA;
            esp_now_add_peer(&peer);
            Serial.printf("espnow: boya encontrada %02X:%02X:%02X:%02X:%02X:%02X\n", mac_boya[0], mac_boya[1],
                          mac_boya[2], mac_boya[3], mac_boya[4], mac_boya[5]);
        }

        // Pérdidas: huecos en seq, promediados (un hueco de 1 en 20 paquetes ≈ 5 %)
        uint32_t hueco = hubo_boya && p.seq > estado.seq ? p.seq - estado.seq - 1 : 0;
        if (hueco > 100) hueco = 0;   // la boya se reinició o estuvo apagada: no son pérdidas
        float perdida = 100.0f * hueco / (hueco + 1);
        estado.perdidas = hubo_boya ? 0.95f * estado.perdidas + 0.05f * perdida : 0;
        estado.rssi = hubo_boya ? 0.8f * estado.rssi + 0.2f * rssi : rssi;

        estado.seq = p.seq;
        estado.distancia_m = p.distancia_m;
        estado.velocidad_ms = p.velocidad_ms;
        estado.rumbo_deg = p.rumbo_deg;
        estado.tds_ppm = p.tds_ppm;
        estado.alarma = p.alarma;
        estado.luz = p.luz;
        estado.simulado = p.simulado;
        ultimo_rx = millis();
        hubo_boya = true;
    }
    estado.ultimo_rx_s = hubo_boya ? (millis() - ultimo_rx) / 1000.0f : 0;
    estado.boya_ok = hubo_boya && millis() - ultimo_rx < TIMEOUT_BOYA_MS;
    if (estado.boya_ok && millis() - ultimo_latido >= LATIDO_MS) {
        ultimo_latido = millis();
        mandar(CMD_LATIDO, 0);
    }
}

static void mandar(TipoComando tipo, uint8_t valor)
{
    if (!conozco_boya) return;
    ComandoBoya c = {MAGIA_DUCTOBOT, tipo, valor};
    esp_now_send(mac_boya, (const uint8_t *)&c, sizeof c);
}

void enlace_boya_luz(bool prender) { mandar(CMD_LUZ, prender); }
void enlace_boya_reiniciar_distancia() { mandar(CMD_REINICIAR_DISTANCIA, 0); }
