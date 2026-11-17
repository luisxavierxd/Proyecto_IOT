// Dashboard de Ductobot en LVGL 9.
//   - El encabezado (logo, pestañas, enlaces, reloj) vive en la capa superior y se ve en todas las pantallas.
//   - Pantalla Estado: tarjeta de sensores (brújula, distancia, TDS), tarjeta de la Pi y perfil de TDS por distancia.
//   - Pantalla Video: video de la GoPro (480x270, lo manda la Pi) y botones.
// Los valores salen de `estado` (estado.h); ui_actualizar() los copia a los widgets.
#include <Arduino.h>
#include <lvgl.h>
#include "estado.h"
#include "ui.h"

// ── Fuentes e imágenes (src/fuentes/ y src/logo_ductobot.c) ────────────────
// Open Sans, la tipografía del manual de marca, con los íconos LV_SYMBOL_* de LVGL incluidos
LV_FONT_DECLARE(open_sans_14);
LV_FONT_DECLARE(open_sans_18);
LV_FONT_DECLARE(open_sans_24);
LV_FONT_DECLARE(open_sans_32);
LV_FONT_DECLARE(open_sans_48);   // solo dígitos, punto y guion (fps y detecciones)
LV_IMAGE_DECLARE(logo_ductobot);

// ── Colores ─────────────────────────────────────────────────────────────────
// Manual de marca: azul #0092D4, celeste #99DDF8 y blanco. Fondo azul muy oscuro, igual que el tema
// "Pits" de la web. Verde/ámbar/rojo se quedan porque significan algo (TDS, enlaces, alarmas).
#define C_FONDO   lv_color_hex(0x071B29)
#define C_PANEL   lv_color_hex(0x0C2534)
#define C_BORDE   lv_color_hex(0x1D4054)
#define C_ETIQUETA lv_color_hex(0xA6C1CF)
#define C_TEXTO   lv_color_hex(0xFFFFFF)
#define C_ACENTO  lv_color_hex(0x0092D4)   // rellenos: pestaña activa, línea del encabezado, botones
#define C_CIELO   lv_color_hex(0x99DDF8)   // acento sobre fondo oscuro: números destacados, aguja, gráfica
#define C_VERDE   lv_color_hex(0x2ECC71)
#define C_AMBAR   lv_color_hex(0xF5A623)
#define C_ROJO    lv_color_hex(0xFF4D4D)
#define C_APAGADO lv_color_hex(0x24495E)

#define ALTO_ENCABEZADO 52
#define FILAS_BUFFER 48   // LVGL dibuja la pantalla en franjas de 800 x 48

static Pantalla *pantalla;

// ── Widgets ─────────────────────────────────────────────────────────────────
static lv_obj_t *scr_estado, *scr_video, *encabezado, *aviso;
static lv_obj_t *led_pi, *led_boya, *reloj, *tab_estado, *tab_video;
static lv_obj_t *banner, *banner_txt;
static lv_obj_t *aguja, *txt_rumbo, *txt_distancia, *txt_velocidad, *txt_tds, *txt_enlace, *caja_alarma;
static lv_point_precise_t puntos_aguja[2];
static lv_obj_t *chip[4], *txt_fps, *txt_detecciones, *barra_temp, *txt_temp;
static lv_obj_t *grafica, *txt_escala_x, *txt_fugas;
static lv_chart_series_t *serie_tds;
static lv_obj_t *ventana_video, *img_video, *txt_sin_video, *txt_video_info, *txt_video_det;
static lv_image_dsc_t dsc_video[2];   // dos descriptores que se alternan: así LVGL nota que cambió la imagen
static int dsc_actual = 0;

// ── Conexión LVGL <-> LovyanGFX ─────────────────────────────────────────────
static uint32_t tick_ms() { return millis(); }

static void flush_cb(lv_display_t *disp, const lv_area_t *a, uint8_t *px)
{
    // pushImageDMA espera a que termine la transferencia anterior; con doble buffer esto es seguro
    pantalla->pushImageDMA(a->x1, a->y1, lv_area_get_width(a), lv_area_get_height(a), (lgfx::rgb565_t *)px);
    lv_display_flush_ready(disp);
}

static lv_obj_t *marcador;   // círculo que sigue al dedo (capa del sistema, encima de todo)

static void touch_cb(lv_indev_t *indev, lv_indev_data_t *data)
{
    uint16_t x, y;
    if (pantalla->getTouch(&x, &y)) {
        data->point.x = x;
        data->point.y = y;
        data->state = LV_INDEV_STATE_PRESSED;
        if (marcador) {
            lv_obj_set_pos(marcador, x - 12, y - 12);
            lv_obj_remove_flag(marcador, LV_OBJ_FLAG_HIDDEN);
        }
    } else {
        data->state = LV_INDEV_STATE_RELEASED;
        if (marcador) lv_obj_add_flag(marcador, LV_OBJ_FLAG_HIDDEN);
    }
}

// ── Ayudantes para crear widgets ────────────────────────────────────────────
static lv_obj_t *texto(lv_obj_t *padre, const lv_font_t *fuente, lv_color_t color, const char *txt)
{
    lv_obj_t *l = lv_label_create(padre);
    lv_obj_set_style_text_font(l, fuente, 0);
    lv_obj_set_style_text_color(l, color, 0);
    lv_label_set_text(l, txt);
    return l;
}

static lv_obj_t *caja(lv_obj_t *padre, int x, int y, int w, int h)
{
    lv_obj_t *o = lv_obj_create(padre);
    lv_obj_remove_flag(o, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_set_pos(o, x, y);
    lv_obj_set_size(o, w, h);
    lv_obj_set_style_pad_all(o, 0, 0);
    lv_obj_set_style_border_width(o, 0, 0);
    lv_obj_set_style_radius(o, 0, 0);
    return o;
}

static lv_obj_t *tarjeta(lv_obj_t *padre, int x, int y, int w, int h, const char *titulo)
{
    lv_obj_t *c = caja(padre, x, y, w, h);
    lv_obj_set_style_bg_color(c, C_PANEL, 0);
    lv_obj_set_style_border_color(c, C_BORDE, 0);
    lv_obj_set_style_border_width(c, 1, 0);
    lv_obj_set_style_radius(c, 10, 0);
    lv_obj_set_style_pad_all(c, 12, 0);
    lv_obj_t *t = texto(c, &open_sans_14, C_ETIQUETA, titulo);
    lv_obj_set_style_text_letter_space(t, 2, 0);
    lv_obj_set_pos(t, 0, 0);
    return c;
}

// Etiqueta chica arriba + valor grande abajo; regresa el valor
static lv_obj_t *dato(lv_obj_t *padre, int x, int y, const char *nombre)
{
    lv_obj_t *k = texto(padre, &open_sans_14, C_ETIQUETA, nombre);
    lv_obj_set_pos(k, x, y);
    lv_obj_t *v = texto(padre, &open_sans_24, C_TEXTO, "--");
    lv_obj_set_pos(v, x, y + 16);
    return v;
}

// TDS en agua (escala aproximada): < 600 ppm bien, 600-900 regular, > 900 malo
#define TDS_REGULAR 600
#define TDS_MALO 900
#define TDS_MAX_GRAFICA 1200
static lv_color_t color_tds(float ppm) { return ppm < TDS_REGULAR ? C_VERDE : ppm < TDS_MALO ? C_AMBAR : C_ROJO; }

static const char *punto_cardinal(float grados)
{
    static const char *nombres[8] = {"N", "NE", "E", "SE", "S", "SO", "O", "NO"};
    return nombres[(int)((grados + 22.5f) / 45) % 8];
}

static lv_obj_t *nueva_pantalla()
{
    lv_obj_t *s = lv_obj_create(NULL);
    lv_obj_remove_flag(s, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_set_style_bg_color(s, C_FONDO, 0);
    return s;
}

static void ir_a(lv_obj_t *scr)
{
    if (lv_screen_active() == scr) return;
    lv_screen_load(scr);
    ui_actualizar();
}

// ── Aviso temporal abajo (al presionar botones) ─────────────────────────────
static void ocultar_aviso(lv_timer_t *t)
{
    lv_obj_add_flag(aviso, LV_OBJ_FLAG_HIDDEN);
    lv_timer_pause(t);
}

static void mostrar_aviso(const char *msg)
{
    static lv_timer_t *t = nullptr;
    if (!t) t = lv_timer_create(ocultar_aviso, 1500, NULL);
    lv_label_set_text(aviso, msg);
    lv_obj_align(aviso, LV_ALIGN_BOTTOM_MID, 0, -16);
    lv_obj_remove_flag(aviso, LV_OBJ_FLAG_HIDDEN);
    lv_timer_reset(t);
    lv_timer_resume(t);
}

// ── Encabezado ──────────────────────────────────────────────────────────────
static void enlace(lv_obj_t *padre, int x, const char *nombre, lv_obj_t **led)
{
    *led = caja(padre, x, 20, 12, 12);
    lv_obj_set_style_radius(*led, LV_RADIUS_CIRCLE, 0);
    lv_obj_t *l = texto(padre, &open_sans_18, C_TEXTO, nombre);
    lv_obj_set_pos(l, x + 20, 15);
}

static void tab_cb(lv_event_t *e)
{
    ir_a((lv_obj_t *)lv_event_get_current_target(e) == tab_video ? scr_video : scr_estado);
}

static lv_obj_t *pestana(lv_obj_t *padre, int x, const char *txt)
{
    lv_obj_t *t = caja(padre, x, 10, 110, 32);
    lv_obj_set_style_radius(t, 16, 0);
    lv_obj_t *l = texto(t, &open_sans_14, C_TEXTO, txt);
    lv_obj_center(l);
    lv_obj_add_event_cb(t, tab_cb, LV_EVENT_CLICKED, NULL);
    return t;
}

static void crear_encabezado()
{
    lv_obj_t *h = encabezado = caja(lv_layer_top(), 0, 0, PANTALLA_ANCHO, ALTO_ENCABEZADO);
    lv_obj_set_style_bg_color(h, C_PANEL, 0);
    lv_obj_set_style_bg_opa(h, LV_OPA_COVER, 0);
    lv_obj_set_style_border_side(h, LV_BORDER_SIDE_BOTTOM, 0);
    lv_obj_set_style_border_color(h, C_ACENTO, 0);
    lv_obj_set_style_border_width(h, 3, 0);

    lv_obj_t *logo = lv_image_create(h);
    lv_image_set_src(logo, &logo_ductobot);
    lv_obj_set_pos(logo, 12, (ALTO_ENCABEZADO - 3 - 40) / 2);
    lv_obj_t *t = texto(h, &open_sans_24, C_TEXTO, "DUCTO-BOT");
    lv_obj_set_style_text_letter_space(t, 2, 0);
    lv_obj_align_to(t, logo, LV_ALIGN_OUT_RIGHT_MID, 10, 0);

    tab_estado = pestana(h, 226, LV_SYMBOL_HOME "  ESTADO");
    tab_video = pestana(h, 342, LV_SYMBOL_VIDEO "  VIDEO");
    enlace(h, 488, "PI", &led_pi);
    enlace(h, 562, "BOYA", &led_boya);

    reloj = texto(h, &open_sans_24, C_TEXTO, "00:00:00");
    lv_obj_align(reloj, LV_ALIGN_RIGHT_MID, -16, 0);
    // Mantener presionado el reloj 3 s = recalibrar el touch
    lv_obj_add_flag(reloj, LV_OBJ_FLAG_CLICKABLE);
    lv_obj_set_ext_click_area(reloj, 10);
    lv_obj_add_event_cb(reloj, [](lv_event_t *e) {
        static uint32_t inicio;
        lv_event_code_t c = lv_event_get_code(e);
        if (c == LV_EVENT_PRESSED) inicio = millis();
        else if (c == LV_EVENT_PRESSING && millis() - inicio > 3000) ui_recalibrar_touch();
    }, LV_EVENT_ALL, NULL);

    // Franja roja de "sin enlace" debajo del encabezado
    banner = caja(lv_layer_top(), 0, ALTO_ENCABEZADO, PANTALLA_ANCHO, 36);
    lv_obj_set_style_bg_color(banner, C_ROJO, 0);
    lv_obj_set_style_bg_opa(banner, LV_OPA_90, 0);
    banner_txt = texto(banner, &open_sans_18, lv_color_white(), "");
    lv_obj_center(banner_txt);
    lv_obj_remove_flag(banner, LV_OBJ_FLAG_CLICKABLE);   // que los toques pasen a la pantalla de abajo
    lv_obj_add_flag(banner, LV_OBJ_FLAG_HIDDEN);

    aviso = texto(lv_layer_top(), &open_sans_18, lv_color_white(), "");
    lv_obj_set_style_bg_color(aviso, C_BORDE, 0);
    lv_obj_set_style_bg_opa(aviso, LV_OPA_COVER, 0);
    lv_obj_set_style_radius(aviso, 8, 0);
    lv_obj_set_style_pad_hor(aviso, 16, 0);
    lv_obj_set_style_pad_ver(aviso, 8, 0);
    lv_obj_add_flag(aviso, LV_OBJ_FLAG_HIDDEN);
}

// ── Pantalla Estado ─────────────────────────────────────────────────────────
static void crear_pantalla_estado()
{
    scr_estado = nueva_pantalla();
    const int y0 = ALTO_ENCABEZADO + 10, alto = 262;

    // Tarjeta de sensores de la boya (llegan por ESP-NOW)
    lv_obj_t *b = tarjeta(scr_estado, 10, y0, 385, alto, "SENSORES");

    caja_alarma = caja(b, 241, -2, 120, 24);
    lv_obj_set_style_bg_color(caja_alarma, C_ROJO, 0);
    lv_obj_set_style_radius(caja_alarma, 12, 0);
    lv_obj_t *al = texto(caja_alarma, &open_sans_14, lv_color_white(), LV_SYMBOL_WARNING " ALARMA");
    lv_obj_center(al);
    lv_obj_add_flag(caja_alarma, LV_OBJ_FLAG_HIDDEN);

    // Brújula: rosa fija con N/E/S/O y una aguja que apunta al rumbo
    lv_obj_t *br = caja(b, 0, 26, 136, 136);
    lv_obj_set_style_radius(br, LV_RADIUS_CIRCLE, 0);
    lv_obj_set_style_bg_color(br, C_FONDO, 0);
    lv_obj_set_style_border_color(br, C_BORDE, 0);
    lv_obj_set_style_border_width(br, 2, 0);
    static const char *cardinales[4] = {"N", "E", "S", "O"};
    static const lv_align_t lugar[4] = {LV_ALIGN_TOP_MID, LV_ALIGN_RIGHT_MID, LV_ALIGN_BOTTOM_MID, LV_ALIGN_LEFT_MID};
    static const int dx[4] = {0, -6, 0, 6}, dy[4] = {4, 0, -4, 0};
    for (int i = 0; i < 4; i++) {
        lv_obj_t *l = texto(br, &open_sans_14, i == 0 ? C_ROJO : C_ETIQUETA, cardinales[i]);
        lv_obj_align(l, lugar[i], dx[i], dy[i]);
    }
    aguja = lv_line_create(br);
    lv_obj_set_size(aguja, 100, 100);
    lv_obj_center(aguja);
    lv_obj_set_style_line_width(aguja, 5, 0);
    lv_obj_set_style_line_color(aguja, C_CIELO, 0);
    lv_obj_set_style_line_rounded(aguja, true, 0);
    lv_obj_t *centro = caja(br, 0, 0, 12, 12);
    lv_obj_set_style_radius(centro, LV_RADIUS_CIRCLE, 0);
    lv_obj_set_style_bg_color(centro, C_TEXTO, 0);
    lv_obj_center(centro);
    txt_rumbo = dato(b, 0, 168, "RUMBO");

    txt_distancia = dato(b, 160, 26, "DISTANCIA");
    lv_obj_set_style_text_font(txt_distancia, &open_sans_32, 0);
    txt_velocidad = dato(b, 160, 84, "VELOCIDAD");
    txt_tds = dato(b, 160, 138, "TDS");
    lv_obj_set_style_text_font(txt_tds, &open_sans_32, 0);

    // Enlace con la boya, en chico abajo
    txt_enlace = texto(b, &open_sans_14, C_ETIQUETA, "");
    lv_obj_set_pos(txt_enlace, 0, 222);

    // Tarjeta de la Raspberry Pi
    lv_obj_t *p = tarjeta(scr_estado, 405, y0, 385, alto, "RASPBERRY PI 5");
    static const char *nombres[4] = {"GoPro", "Coral", "Internet", "Tailscale"};
    for (int i = 0; i < 4; i++) {
        chip[i] = caja(p, i * 90, 26, 83, 30);
        lv_obj_set_style_radius(chip[i], 15, 0);
        lv_obj_t *l = texto(chip[i], &open_sans_14, lv_color_white(), nombres[i]);
        lv_obj_center(l);
    }
    lv_obj_t *fl = texto(p, &open_sans_14, C_ETIQUETA, "INFERENCIA");
    lv_obj_set_pos(fl, 0, 72);
    txt_fps = texto(p, &open_sans_48, C_CIELO, "--");
    lv_obj_set_pos(txt_fps, 0, 90);
    lv_obj_t *fu = texto(p, &open_sans_14, C_ETIQUETA, "fps");   // debajo del número (a la derecha lo tapaba)
    lv_obj_set_pos(fu, 0, 144);

    txt_detecciones = dato(p, 200, 72, "DETECCIONES");
    lv_obj_set_style_text_font(txt_detecciones, &open_sans_48, 0);

    lv_obj_t *tl = texto(p, &open_sans_14, C_ETIQUETA, "TEMPERATURA CPU");
    lv_obj_set_pos(tl, 0, 170);
    barra_temp = lv_bar_create(p);
    lv_obj_set_size(barra_temp, 260, 16);
    lv_obj_set_pos(barra_temp, 0, 200);
    lv_bar_set_range(barra_temp, 30, 90);
    lv_obj_set_style_bg_color(barra_temp, C_APAGADO, LV_PART_MAIN);
    txt_temp = texto(p, &open_sans_24, C_TEXTO, "--");
    lv_obj_set_pos(txt_temp, 275, 194);

    // Perfil: TDS (eje Y, 0..1200 ppm) contra distancia recorrida (eje X, crece solo)
    int yc = y0 + alto + 10;
    lv_obj_t *c = tarjeta(scr_estado, 10, yc, 780, PANTALLA_ALTO - yc - 10, "TDS A LO LARGO DE LA TUBERIA");
    txt_escala_x = texto(c, &open_sans_14, C_ETIQUETA, "");
    lv_obj_align(txt_escala_x, LV_ALIGN_TOP_RIGHT, 0, 0);
    txt_fugas = texto(c, &open_sans_14, C_ETIQUETA, "");
    lv_obj_align(txt_fugas, LV_ALIGN_TOP_RIGHT, -100, 0);   // a la izquierda de la escala
    grafica = lv_chart_create(c);
    lv_obj_set_pos(grafica, 0, 22);
    lv_obj_set_size(grafica, 754, 82);
    lv_chart_set_type(grafica, LV_CHART_TYPE_SCATTER);
    lv_chart_set_point_count(grafica, 300);
    lv_chart_set_div_line_count(grafica, 3, 0);
    lv_chart_set_range(grafica, LV_CHART_AXIS_PRIMARY_Y, 0, TDS_MAX_GRAFICA);
    lv_chart_set_update_mode(grafica, LV_CHART_UPDATE_MODE_SHIFT);
    lv_obj_set_style_bg_opa(grafica, LV_OPA_TRANSP, 0);
    lv_obj_set_style_border_width(grafica, 0, 0);
    lv_obj_set_style_pad_all(grafica, 0, 0);
    lv_obj_set_style_line_color(grafica, C_BORDE, LV_PART_MAIN);
    lv_obj_set_style_line_width(grafica, 2, LV_PART_ITEMS);
    lv_obj_set_style_size(grafica, 0, 0, LV_PART_INDICATOR);
    serie_tds = lv_chart_add_series(grafica, C_CIELO, LV_CHART_AXIS_PRIMARY_Y);

    // Líneas de umbral (600 y 900 ppm)
    static const int umbral[2] = {TDS_REGULAR, TDS_MALO};
    for (int i = 0; i < 2; i++) {
        lv_obj_t *u = caja(grafica, 0, 82 - 82 * umbral[i] / TDS_MAX_GRAFICA, 754, 1);
        lv_obj_set_style_bg_color(u, i ? C_ROJO : C_AMBAR, 0);
        lv_obj_set_style_bg_opa(u, LV_OPA_50, 0);
    }
}

// ── Pantalla Video ──────────────────────────────────────────────────────────
static void boton_cb(lv_event_t *e)
{
    lv_obj_t *b = (lv_obj_t *)lv_event_get_current_target(e);
    Boton id = (Boton)(intptr_t)lv_event_get_user_data(e);
    bool activo = false;
    switch (id) {
    case BOTON_ESTADO: ir_a(scr_estado); break;
    case BOTON_CAPTURA: mostrar_aviso(LV_SYMBOL_WARNING "  Fuga marcada en este punto"); break;
    case BOTON_DETECCION:
        activo = lv_obj_has_state(b, LV_STATE_CHECKED);
        lv_label_set_text(lv_obj_get_child(b, 0), activo ? LV_SYMBOL_EYE_OPEN "  Deteccion ON" : LV_SYMBOL_EYE_CLOSE "  Deteccion OFF");
        mostrar_aviso(activo ? "Deteccion activada" : "Deteccion desactivada");
        break;
    case BOTON_CORRIDA: mostrar_aviso(LV_SYMBOL_REFRESH "  Nueva corrida: distancia en 0"); break;
    }
    ui_boton_presionado(id, activo);
}

static lv_obj_t *boton(lv_obj_t *padre, int y, const char *txt, lv_color_t color, Boton id)
{
    lv_obj_t *b = lv_button_create(padre);
    lv_obj_set_pos(b, 0, y);
    lv_obj_set_size(b, 280, 62);
    lv_obj_set_style_bg_color(b, color, 0);
    lv_obj_set_style_bg_color(b, lv_color_lighten(color, 60), LV_STATE_PRESSED);
    lv_obj_set_style_radius(b, 10, 0);
    lv_obj_set_style_shadow_width(b, 0, 0);
    lv_obj_t *l = texto(b, &open_sans_18, lv_color_white(), txt);
    lv_obj_center(l);
    // Nueva corrida reinicia la distancia: se mantiene presionado para no hacerlo por accidente
    lv_event_code_t evento = id == BOTON_DETECCION ? LV_EVENT_VALUE_CHANGED
                           : id == BOTON_CORRIDA   ? LV_EVENT_LONG_PRESSED
                                                   : LV_EVENT_CLICKED;
    lv_obj_add_event_cb(b, boton_cb, evento, (void *)(intptr_t)id);
    if (id == BOTON_CORRIDA)
        lv_obj_add_event_cb(b, [](lv_event_t *) { mostrar_aviso("Manten presionado para nueva corrida"); }, LV_EVENT_SHORT_CLICKED, NULL);
    return b;
}

static void crear_pantalla_video()
{
    scr_video = nueva_pantalla();
    const int vx = 10, vy = ALTO_ENCABEZADO + 10;

    // Video de la GoPro (480x270). Las detecciones ya vienen dibujadas en el cuadro desde la Pi.
    ventana_video = caja(scr_video, vx, vy, 480, 270);
    lv_obj_set_style_bg_color(ventana_video, C_PANEL, 0);
    lv_obj_set_style_bg_grad_color(ventana_video, lv_color_hex(0x05080C), 0);
    lv_obj_set_style_bg_grad_dir(ventana_video, LV_GRAD_DIR_VER, 0);
    lv_obj_set_style_border_color(ventana_video, C_BORDE, 0);
    lv_obj_set_style_border_width(ventana_video, 1, 0);
    lv_obj_set_style_pad_all(ventana_video, 0, 0);
    txt_sin_video = texto(ventana_video, &open_sans_18, C_ETIQUETA, LV_SYMBOL_IMAGE "  Sin video");
    lv_obj_center(txt_sin_video);
    img_video = lv_image_create(ventana_video);
    lv_obj_center(img_video);
    lv_obj_add_flag(img_video, LV_OBJ_FLAG_HIDDEN);


    txt_video_info = texto(scr_video, &open_sans_18, C_TEXTO, "");
    lv_obj_set_pos(txt_video_info, vx, vy + 270 + 14);
    txt_video_det = texto(scr_video, &open_sans_14, C_ETIQUETA, "");
    lv_obj_set_pos(txt_video_det, vx, vy + 270 + 44);

    lv_obj_t *lado = caja(scr_video, 505, vy, 285, PANTALLA_ALTO - vy - 10);
    lv_obj_set_style_bg_opa(lado, LV_OPA_TRANSP, 0);
    boton(lado, 0, LV_SYMBOL_HOME "  Estado", C_APAGADO, BOTON_ESTADO);
    boton(lado, 74, LV_SYMBOL_WARNING "  Marcar fuga", lv_color_hex(0xD9480F), BOTON_CAPTURA);
    lv_obj_t *det = boton(lado, 148, LV_SYMBOL_EYE_OPEN "  Deteccion ON", C_APAGADO, BOTON_DETECCION);
    lv_obj_add_flag(det, LV_OBJ_FLAG_CHECKABLE);
    lv_obj_add_state(det, LV_STATE_CHECKED);
    lv_obj_set_style_bg_color(det, lv_color_hex(0x238636), LV_STATE_CHECKED);
    boton(lado, 222, LV_SYMBOL_REFRESH "  Nueva corrida", C_ACENTO, BOTON_CORRIDA);
}

// ── Actualizar valores ──────────────────────────────────────────────────────
static void hhmmss(char *out, size_t n, uint32_t s)
{
    snprintf(out, n, "%02lu:%02lu:%02lu", (unsigned long)(s / 3600), (unsigned long)(s / 60 % 60), (unsigned long)(s % 60));
}

static void pintar_chip(lv_obj_t *c, bool on) { lv_obj_set_style_bg_color(c, on ? C_VERDE : C_APAGADO, 0); }

void ui_actualizar()
{
    const EstadoSistema &e = estado;
    char s[48];

    lv_obj_set_style_bg_color(led_pi, e.pi_ok ? C_VERDE : C_ROJO, 0);
    lv_obj_set_style_bg_color(led_boya, e.boya_ok ? C_VERDE : C_ROJO, 0);
    hhmmss(s, sizeof s, millis() / 1000);
    lv_label_set_text(reloj, s);

    bool en_video = lv_screen_active() == scr_video;
    lv_obj_set_style_bg_color(tab_estado, en_video ? C_PANEL : C_ACENTO, 0);
    lv_obj_set_style_bg_color(tab_video, en_video ? C_ACENTO : C_PANEL, 0);

    if (!e.pi_ok || !e.boya_ok) {
        lv_label_set_text(banner_txt, !e.pi_ok && !e.boya_ok ? LV_SYMBOL_WARNING "  PI SIN ENLACE  /  BOYA SIN SENAL"
                                      : !e.pi_ok           ? LV_SYMBOL_WARNING "  PI SIN ENLACE"
                                                           : LV_SYMBOL_WARNING "  BOYA SIN SENAL");
        lv_obj_remove_flag(banner, LV_OBJ_FLAG_HIDDEN);
    } else {
        lv_obj_add_flag(banner, LV_OBJ_FLAG_HIDDEN);
    }

    if (!en_video) {
        // Aguja: de una colita corta al lado opuesto hasta la punta (0° arriba, sentido horario)
        float rad = e.rumbo_deg * PI / 180;
        float sx = sinf(rad), sy = -cosf(rad);
        puntos_aguja[0] = {(lv_value_precise_t)(50 - 14 * sx), (lv_value_precise_t)(50 - 14 * sy)};
        puntos_aguja[1] = {(lv_value_precise_t)(50 + 44 * sx), (lv_value_precise_t)(50 + 44 * sy)};
        lv_line_set_points(aguja, puntos_aguja, 2);
        snprintf(s, sizeof s, "%.0f\xC2\xB0 %s", e.rumbo_deg, punto_cardinal(e.rumbo_deg));   // 245° SO
        lv_label_set_text(txt_rumbo, s);

        snprintf(s, sizeof s, "%.1f m", e.distancia_m);
        lv_label_set_text(txt_distancia, s);
        snprintf(s, sizeof s, "%.2f m/s", e.velocidad_ms);
        lv_label_set_text(txt_velocidad, s);
        lv_label_set_text_fmt(txt_tds, "%d ppm", (int)e.tds_ppm);
        lv_obj_set_style_text_color(txt_tds, color_tds(e.tds_ppm), 0);

        snprintf(s, sizeof s, "Boya: %d dBm   perdidas %.1f %%   hace %.1f s%s", (int)e.rssi, e.perdidas, e.ultimo_rx_s,
                 e.simulado ? "   (sensores simulados)" : "");
        lv_label_set_text(txt_enlace, s);
        lv_obj_set_style_text_color(txt_enlace, !e.boya_ok ? C_ROJO : e.perdidas > 5 || e.rssi < -85 ? C_AMBAR : C_ETIQUETA, 0);
        if (!e.pi_ok) lv_label_set_text(txt_fugas, "");
        else if (e.fugas == 0) lv_label_set_text(txt_fugas, "Sin fugas");
        else if (e.ultima_fuga_m < 0) lv_label_set_text_fmt(txt_fugas, LV_SYMBOL_WARNING " %d FUGAS", e.fugas);
        else {
            snprintf(s, sizeof s, LV_SYMBOL_WARNING " %d FUGA%s  ultima a %.1f m", e.fugas, e.fugas > 1 ? "S" : "", e.ultima_fuga_m);
            lv_label_set_text(txt_fugas, s);
        }
        lv_obj_set_style_text_color(txt_fugas, e.fugas ? C_ROJO : C_ETIQUETA, 0);
        if (e.alarma) lv_obj_remove_flag(caja_alarma, LV_OBJ_FLAG_HIDDEN);
        else lv_obj_add_flag(caja_alarma, LV_OBJ_FLAG_HIDDEN);

        pintar_chip(chip[0], e.pi_ok && e.gopro);
        pintar_chip(chip[1], e.pi_ok && e.coral);
        pintar_chip(chip[2], e.pi_ok && e.internet);
        pintar_chip(chip[3], e.pi_ok && e.tailscale);
        if (e.pi_ok) snprintf(s, sizeof s, "%.1f", e.fps_inferencia);
        else snprintf(s, sizeof s, "--");
        lv_label_set_text(txt_fps, s);
        lv_label_set_text_fmt(txt_detecciones, "%d", e.detecciones);
        lv_obj_set_style_text_color(txt_detecciones, e.detecciones ? C_ROJO : C_TEXTO, 0);
        lv_bar_set_value(barra_temp, (int)e.temp_cpu, LV_ANIM_OFF);
        lv_obj_set_style_bg_color(barra_temp, e.temp_cpu > 75 ? C_ROJO : e.temp_cpu > 60 ? C_AMBAR : C_VERDE, LV_PART_INDICATOR);
        snprintf(s, sizeof s, "%.0f \xC2\xB0" "C", e.temp_cpu);   // °C
        lv_label_set_text(txt_temp, s);
    } else {
        snprintf(s, sizeof s, "%.1f fps   decode %lu ms", e.fps_video, (unsigned long)e.decode_ms);
        lv_label_set_text(txt_video_info, s);
        lv_label_set_text_fmt(txt_video_det, "Detecciones en cuadro: %d", e.detecciones);
    }
}

// Agrega un punto al perfil cada que la boya avanza 10 cm. El eje X crece de 10 en 10 m;
// si la distancia regresa a menos (nueva corrida) se borra el perfil.
static void grafica_cb(lv_timer_t *t)
{
    static float ultima = -1;
    static int escala_m = 0;
    float d = estado.distancia_m;
    if (!estado.boya_ok) return;
    if (d < ultima - 0.5f) {
        lv_chart_set_all_value(grafica, serie_tds, LV_CHART_POINT_NONE);
        ultima = -1;
    }
    int necesaria = max(10, ((int)d / 10 + 1) * 10);
    if (necesaria != escala_m) {
        escala_m = necesaria;
        lv_chart_set_range(grafica, LV_CHART_AXIS_PRIMARY_X, 0, escala_m * 10);   // en decímetros
        lv_label_set_text_fmt(txt_escala_x, "0 - %d m", escala_m);
    }
    if (d - ultima < 0.1f) return;
    ultima = d;
    lv_chart_set_next_value2(grafica, serie_tds, (int32_t)(d * 10), (int32_t)min(estado.tds_ppm, (float)TDS_MAX_GRAFICA));
}

static void actualizar_cb(lv_timer_t *t) { ui_actualizar(); }

bool ui_en_video() { return lv_screen_active() == scr_video; }

void ui_video_mostrar(const uint16_t *rgb565, int w, int h)
{
    dsc_actual ^= 1;
    lv_image_dsc_t &d = dsc_video[dsc_actual];
    d.header.magic = LV_IMAGE_HEADER_MAGIC;
    d.header.cf = LV_COLOR_FORMAT_RGB565;
    d.header.w = w;
    d.header.h = h;
    d.header.stride = w * 2;
    d.data_size = w * h * 2;
    d.data = (const uint8_t *)rgb565;
    lv_image_cache_drop(&d);
    lv_image_set_src(img_video, &d);
    if (lv_obj_has_flag(img_video, LV_OBJ_FLAG_HIDDEN)) {
        lv_obj_remove_flag(img_video, LV_OBJ_FLAG_HIDDEN);
        lv_obj_add_flag(txt_sin_video, LV_OBJ_FLAG_HIDDEN);
    }
}

void ui_video_sin_senal()
{
    lv_obj_add_flag(img_video, LV_OBJ_FLAG_HIDDEN);
    lv_obj_remove_flag(txt_sin_video, LV_OBJ_FLAG_HIDDEN);
}

void ui_iniciar(Pantalla &lcd)
{
    pantalla = &lcd;
    lv_init();
    lv_tick_set_cb(tick_ms);

    lv_display_t *d = lv_display_create(PANTALLA_ANCHO, PANTALLA_ALTO);
    size_t bytes = PANTALLA_ANCHO * FILAS_BUFFER * 2;
    void *buf1 = heap_caps_malloc(bytes, MALLOC_CAP_DMA | MALLOC_CAP_INTERNAL);
    void *buf2 = heap_caps_malloc(bytes, MALLOC_CAP_DMA | MALLOC_CAP_INTERNAL);
    lv_display_set_buffers(d, buf1, buf2, bytes, LV_DISPLAY_RENDER_MODE_PARTIAL);
    lv_display_set_flush_cb(d, flush_cb);

    lv_indev_t *t = lv_indev_create();
    lv_indev_set_type(t, LV_INDEV_TYPE_POINTER);
    lv_indev_set_read_cb(t, touch_cb);

    marcador = lv_obj_create(lv_layer_sys());
    lv_obj_remove_flag(marcador, LV_OBJ_FLAG_CLICKABLE);
    lv_obj_set_size(marcador, 24, 24);
    lv_obj_set_style_radius(marcador, LV_RADIUS_CIRCLE, 0);
    lv_obj_set_style_bg_opa(marcador, LV_OPA_TRANSP, 0);
    lv_obj_set_style_border_color(marcador, lv_color_hex(0xFFFF00), 0);
    lv_obj_set_style_border_width(marcador, 3, 0);
    lv_obj_add_flag(marcador, LV_OBJ_FLAG_HIDDEN);

    crear_encabezado();
    crear_pantalla_estado();
    crear_pantalla_video();
    lv_screen_load(scr_estado);
    ui_actualizar();

    lv_timer_create(actualizar_cb, 250, NULL);
    lv_timer_create(grafica_cb, 200, NULL);
}
