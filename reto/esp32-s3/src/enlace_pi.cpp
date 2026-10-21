// Enlace con la Raspberry Pi por el USB del CH343 (Serial, 115200).
// Una línea de JSON por mensaje; así se puede ver y probar con cualquier monitor serial.
//
//   S3 -> Pi, cada 500 ms (telemetría de la boya):
//     {"t":"tel","seq":123,"boya":1,"dist":12.34,"vel":0.31,"rumbo":245.0,"tds":350,"alarma":0,"rssi":-62,"perd":0.3,"sim":3}
//     (sim = bits SIM_* de paquete_boya.h: 1 = movimiento simulado, 2 = TDS simulado)
//   S3 -> Pi, al presionar un botón de la pantalla Video ("captura" = Marcar fuga):
//     {"t":"cmd","boton":"captura","activo":0}
//   Pi -> S3, cada 1 s (también sirve de heartbeat: sin él por 2.5 s se marca "PI SIN ENLACE"):
//     {"t":"pi","gopro":1,"coral":1,"inet":1,"tailscale":1,"fps":14.5,"temp":55.2,"det":0,"fugas":2,"fuga_m":7.3}
//
// Los mensajes de diagnóstico (Serial.println normales) no empiezan con '{' y la Pi solo los muestra en su log.
#include <ArduinoJson.h>
#include "estado.h"
#include "ui.h"

#define PERIODO_TELEMETRIA_MS 500
#define TIMEOUT_PI_MS 2500

static uint32_t ultimo_pi = 0;
static bool hubo_pi = false;

static void procesar_linea(const char *linea)
{
    if (linea[0] != '{') return;
    JsonDocument doc;
    if (deserializeJson(doc, linea)) return;   // línea cortada o con basura
    if (doc["t"] != "pi") return;
    estado.gopro = doc["gopro"] | 0;
    estado.coral = doc["coral"] | 0;
    estado.internet = doc["inet"] | 0;
    estado.tailscale = doc["tailscale"] | 0;
    estado.fps_inferencia = doc["fps"] | 0.0f;
    estado.temp_cpu = doc["temp"] | 0.0f;
    estado.detecciones = doc["det"] | 0;
    estado.fugas = doc["fugas"] | 0;
    estado.ultima_fuga_m = doc["fuga_m"] | -1.0f;
    ultimo_pi = millis();
    hubo_pi = true;
}

static void enviar_telemetria()
{
    const EstadoSistema &e = estado;
    Serial.printf("{\"t\":\"tel\",\"seq\":%lu,\"boya\":%d,\"dist\":%.2f,\"vel\":%.2f,\"rumbo\":%.1f,\"tds\":%.0f,"
                  "\"alarma\":%d,\"rssi\":%d,\"perd\":%.1f,\"sim\":%d}\n",
                  (unsigned long)e.seq, e.boya_ok, e.distancia_m, e.velocidad_ms, e.rumbo_deg, e.tds_ppm,
                  e.alarma, (int)e.rssi, e.perdidas, e.simulado);
}

void enlace_pi_actualizar()
{
    static char linea[256];
    static size_t n = 0;
    while (Serial.available()) {
        char c = Serial.read();
        if (c == '\n' || c == '\r') {
            linea[n] = 0;
            if (n) procesar_linea(linea);
            n = 0;
        } else if (n < sizeof linea - 1) {
            linea[n++] = c;
        } else {
            n = 0;   // línea demasiado larga: se descarta
        }
    }
    estado.pi_ok = hubo_pi && millis() - ultimo_pi < TIMEOUT_PI_MS;

    static uint32_t ultima_tel = 0;
    if (millis() - ultima_tel >= PERIODO_TELEMETRIA_MS) {
        ultima_tel = millis();
        enviar_telemetria();
    }
}

void enlace_pi_boton(const char *nombre, bool activo)
{
    Serial.printf("{\"t\":\"cmd\",\"boton\":\"%s\",\"activo\":%d}\n", nombre, activo);
}
