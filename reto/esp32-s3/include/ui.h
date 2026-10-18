#pragma once
// Dashboard en LVGL: pantalla Estado (boya + Pi + historial) y pantalla Video (ventana 480x270 + botones).
#include "pantalla.h"

void ui_iniciar(Pantalla &lcd);   // después de lcd.init() y de calibrar el touch
void ui_actualizar();             // copia `estado` a los widgets (lo llama un timer de LVGL)

// Botones de la pantalla Video. Más adelante cada uno manda un TOUCH_CMD a la Pi.
enum Boton { BOTON_ESTADO, BOTON_CAPTURA, BOTON_DETECCION, BOTON_LUZ, BOTON_DETENER };
void ui_boton_presionado(Boton b, bool activo);   // definida en main.cpp
void ui_recalibrar_touch();                       // definida en main.cpp (reloj presionado 3 s)
