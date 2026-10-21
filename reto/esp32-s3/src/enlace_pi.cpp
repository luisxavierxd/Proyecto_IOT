// Enlace con la Raspberry Pi por el USB del CH343 (Serial, a BAUDIOS_PI = 2 Mbaud por el video).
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
// Video (solo mientras está abierta la pantalla Video):
//   S3 -> Pi, cada 1 s:            {"t":"vid","on":1}
//   Pi -> S3, un cuadro:           0x01 'V' <largo uint32 little endian> <JPEG>
//   S3 -> Pi, al terminar de dibujarlo: {"t":"vid","ok":N}   (la Pi no manda otro hasta recibir esto)
// El 0x01 nunca aparece en el JSON, así que distingue un cuadro de una línea.
//
// Los mensajes de diagnóstico (Serial.println normales) no empiezan con '{' y la Pi solo los muestra en su log.
#include <ArduinoJson.h>
#include "estado.h"
#include "ui.h"

#define PERIODO_TELEMETRIA_MS 500
#define TIMEOUT_PI_MS 2500
#define MAX_CUADRO (64 * 1024)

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

// Cuadro de video en camino
enum Modo { LINEA, CABECERA, CUADRO };
static Modo modo = LINEA;
static uint8_t cabecera[5];   // 'V' + largo
static size_t n_cabecera = 0, largo = 0, recibidos = 0;
static uint8_t *cuadro;
static uint32_t cuadros = 0;

static void cuadro_completo()
{
    if (video_cuadro(cuadro, largo)) cuadros++;
    Serial.printf("{\"t\":\"vid\",\"ok\":%lu}\n", (unsigned long)cuadros);   // aunque falle: que mande el siguiente
}

void enlace_pi_actualizar()
{
    static char linea[256];
    static size_t n = 0;
    if (!cuadro) cuadro = (uint8_t *)heap_caps_malloc(MAX_CUADRO, MALLOC_CAP_SPIRAM);
    while (Serial.available()) {
        if (modo == CUADRO) {   // bytes del JPEG: se leen de golpe
            recibidos += Serial.read(cuadro + recibidos, min((size_t)Serial.available(), largo - recibidos));
            if (recibidos == largo) {
                modo = LINEA;
                cuadro_completo();
            }
            continue;
        }
        char c = Serial.read();
        if (modo == CABECERA) {
            cabecera[n_cabecera++] = c;
            if (n_cabecera < sizeof cabecera) continue;
            memcpy(&largo, cabecera + 1, 4);
            bool valido = cabecera[0] == 'V' && largo > 0 && largo <= MAX_CUADRO && cuadro;
            modo = valido ? CUADRO : LINEA;
            recibidos = 0;
            continue;
        }
        if (c == 0x01) {   // empieza un cuadro de video
            modo = CABECERA;
            n_cabecera = 0;
            n = 0;
            continue;
        }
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

    // Pedir video mientras esté abierta la pantalla Video
    static uint32_t ultimo_pedido = 0;
    if (ui_en_video() && millis() - ultimo_pedido >= 1000) {
        ultimo_pedido = millis();
        Serial.print("{\"t\":\"vid\",\"on\":1}\n");
    }
    video_revisar();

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
