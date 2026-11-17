#pragma once
// Dashboard en LVGL: pantalla Estado (boya + Pi + historial) y pantalla Video (ventana 480x270 + botones).
#include "pantalla.h"

void ui_iniciar(Pantalla &lcd);   // después de lcd.init() y de calibrar el touch
void ui_actualizar();             // copia `estado` a los widgets (lo llama un timer de LVGL)

// Video (video.cpp decodifica, la UI lo muestra en la ventana de la pantalla Video)
#define VIDEO_ANCHO 480
#define VIDEO_ALTO 270
bool ui_en_video();                                        // está abierta la pantalla Video
void ui_video_mostrar(const uint16_t *rgb565, int w, int h);   // cuadro nuevo (el búfer debe seguir vivo)
void ui_video_sin_senal();                                 // quita la imagen y muestra "Sin video"

// Botones de la pantalla Video; cada uno se avisa a la Pi (ver ui_boton_presionado en main.cpp).
// La luz de la cámara es una luz de buceo con su propio interruptor: no tiene botón.
enum Boton { BOTON_ESTADO, BOTON_CAPTURA, BOTON_DETECCION, BOTON_CORRIDA };
void ui_boton_presionado(Boton b, bool activo);   // definida en main.cpp
void ui_recalibrar_touch();                       // definida en main.cpp (reloj presionado 3 s)
