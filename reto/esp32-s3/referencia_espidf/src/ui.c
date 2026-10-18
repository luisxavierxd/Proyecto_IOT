// LVGL 9 UI on top of display.c. Header lives on the top layer; Estado / Video are full screens below it.
// Navigation by touch (header tabs, video buttons). Data is simulated until USB / ESP-NOW feed the real values.
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include "esp_log.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "lvgl.h"
#include "display.h"
#include "pins.h"
#include "touch.h"
#include "ui.h"

#define UI_SIM_DATA 1   // fake values until the Pi / buoy links exist

static const char *TAG = "ui";

// ── Paleta ──────────────────────────────────────────────────────────────────
#define C_BG     lv_color_hex(0x0B0F14)
#define C_PANEL  lv_color_hex(0x151B23)
#define C_BORDER lv_color_hex(0x263040)
#define C_LABEL  lv_color_hex(0x8A96A8)
#define C_TEXT   lv_color_hex(0xE6EDF3)
#define C_ACCENT lv_color_hex(0x00C8FF)
#define C_GREEN  lv_color_hex(0x2ECC71)
#define C_AMBER  lv_color_hex(0xF5A623)
#define C_RED    lv_color_hex(0xFF4D4D)
#define C_OFF    lv_color_hex(0x323C4A)

#define HDR_H 52
#define DRAW_ROWS 48

// ── Estado simulado ─────────────────────────────────────────────────────────
typedef struct {
    bool pi_ok, buoy_ok;
    float batt, rssi, loss_pct;
    uint32_t seq, buoy_uptime_s;
    float last_rx_s;
    bool alarm;
    bool gopro, coral, internet, tailscale;
    float infer_fps, video_fps, temp_c;
    int detections;
    uint32_t decode_ms;
} model_t;
static model_t m;

// ── Widgets ─────────────────────────────────────────────────────────────────
static lv_obj_t *scr_status, *scr_video, *header, *toast;
static lv_obj_t *hdr_pi_led, *hdr_buoy_led, *hdr_clock, *hdr_tab_status, *hdr_tab_video;
static lv_obj_t *banner, *banner_lbl;
static lv_obj_t *arc_batt, *lbl_batt, *lbl_rssi, *sig_bars[4], *lbl_loss, *lbl_buoy_up, *lbl_last_rx, *lbl_seq, *alarm_box;
static lv_obj_t *chip[4], *lbl_fps, *lbl_det, *bar_temp, *lbl_temp;
static lv_obj_t *chart;
static lv_chart_series_t *ser_rssi, *ser_fps;
static lv_obj_t *vid_box, *vid_det, *vid_det_lbl, *lbl_vid_stats, *lbl_vid_dets;

// ── Display glue ────────────────────────────────────────────────────────────
static uint32_t tick_ms(void) { return (uint32_t)(esp_timer_get_time() / 1000); }

static void IRAM_ATTR flush_done(void *disp) { lv_display_flush_ready(disp); }

static void flush_cb(lv_display_t *disp, const lv_area_t *a, uint8_t *px)
{
    display_push_async(a->x1, a->y1, lv_area_get_width(a), lv_area_get_height(a), px, flush_done, disp);
}

// DMA from internal RAM needs 4-byte sizes: keep widths even
static void rounder_cb(lv_event_t *e)
{
    lv_area_t *a = lv_event_get_param(e);
    a->x1 &= ~1;
    a->x2 |= 1;
}

// ── Helpers ─────────────────────────────────────────────────────────────────
static lv_obj_t *label(lv_obj_t *p, const lv_font_t *f, lv_color_t c, const char *txt)
{
    lv_obj_t *l = lv_label_create(p);
    lv_obj_set_style_text_font(l, f, 0);
    lv_obj_set_style_text_color(l, c, 0);
    lv_label_set_text(l, txt);
    return l;
}

static lv_obj_t *box(lv_obj_t *p, int x, int y, int w, int h)
{
    lv_obj_t *o = lv_obj_create(p);
    lv_obj_remove_flag(o, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_set_pos(o, x, y);
    lv_obj_set_size(o, w, h);
    lv_obj_set_style_pad_all(o, 0, 0);
    lv_obj_set_style_border_width(o, 0, 0);
    lv_obj_set_style_radius(o, 0, 0);
    return o;
}

static lv_obj_t *card(lv_obj_t *p, int x, int y, int w, int h, const char *title)
{
    lv_obj_t *c = box(p, x, y, w, h);
    lv_obj_set_style_bg_color(c, C_PANEL, 0);
    lv_obj_set_style_border_color(c, C_BORDER, 0);
    lv_obj_set_style_border_width(c, 1, 0);
    lv_obj_set_style_radius(c, 10, 0);
    lv_obj_set_style_pad_all(c, 12, 0);
    lv_obj_t *t = label(c, &lv_font_montserrat_14, C_LABEL, title);
    lv_obj_set_style_text_letter_space(t, 2, 0);
    lv_obj_set_pos(t, 0, 0);
    return c;
}

static lv_obj_t *kv_row(lv_obj_t *p, int x, int y, const char *key)
{
    lv_obj_t *k = label(p, &lv_font_montserrat_14, C_LABEL, key);
    lv_obj_set_pos(k, x, y);
    lv_obj_t *v = label(p, &lv_font_montserrat_24, C_TEXT, "--");
    lv_obj_set_pos(v, x, y + 16);
    return v;
}

static lv_color_t level_color(float pct)   // Quantum thresholds
{
    return pct > 50 ? C_GREEN : pct >= 20 ? C_AMBER : C_RED;
}

static lv_obj_t *screen(void)
{
    lv_obj_t *s = lv_obj_create(NULL);
    lv_obj_remove_flag(s, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_set_style_bg_color(s, C_BG, 0);
    return s;
}

// ── Header (top layer) ──────────────────────────────────────────────────────
static lv_obj_t *hdr_link(lv_obj_t *p, int x, const char *name, lv_obj_t **led)
{
    *led = box(p, x, 20, 12, 12);
    lv_obj_set_style_radius(*led, LV_RADIUS_CIRCLE, 0);
    lv_obj_t *l = label(p, &lv_font_montserrat_18, C_TEXT, name);
    lv_obj_set_pos(l, x + 20, 15);
    return l;
}

static lv_obj_t *hdr_tab(lv_obj_t *p, int x, const char *txt)
{
    lv_obj_t *t = box(p, x, 10, 110, 32);
    lv_obj_set_style_radius(t, 16, 0);
    lv_obj_t *l = label(t, &lv_font_montserrat_14, C_TEXT, txt);
    lv_obj_center(l);
    return t;
}

static void refresh(void);

static void go(lv_obj_t *scr)
{
    if (lv_screen_active() == scr) return;
    lv_screen_load(scr);
    refresh();
}

static void tab_cb(lv_event_t *e) { go(lv_event_get_current_target(e) == hdr_tab_video ? scr_video : scr_status); }

static void build_header(void)
{
    lv_obj_t *h = header = box(lv_layer_top(), 0, 0, LCD_W, HDR_H);
    lv_obj_set_style_bg_color(h, C_PANEL, 0);
    lv_obj_set_style_bg_opa(h, LV_OPA_COVER, 0);
    lv_obj_set_style_border_side(h, LV_BORDER_SIDE_BOTTOM, 0);
    lv_obj_set_style_border_color(h, C_ACCENT, 0);
    lv_obj_set_style_border_width(h, 2, 0);

    lv_obj_t *t = label(h, &lv_font_montserrat_24, C_ACCENT, "DUCTOBOT");
    lv_obj_set_style_text_letter_space(t, 3, 0);
    lv_obj_set_pos(t, 16, 12);

    hdr_tab_status = hdr_tab(h, 210, LV_SYMBOL_HOME "  ESTADO");
    hdr_tab_video = hdr_tab(h, 330, LV_SYMBOL_VIDEO "  VIDEO");
    lv_obj_add_event_cb(hdr_tab_status, tab_cb, LV_EVENT_CLICKED, NULL);
    lv_obj_add_event_cb(hdr_tab_video, tab_cb, LV_EVENT_CLICKED, NULL);

    hdr_link(h, 480, "PI", &hdr_pi_led);
    hdr_link(h, 560, "BOYA", &hdr_buoy_led);

    hdr_clock = label(h, &lv_font_montserrat_24, C_TEXT, "00:00:00");
    lv_obj_align(hdr_clock, LV_ALIGN_RIGHT_MID, -16, 0);

    // Link-loss banner right under the header
    banner = box(lv_layer_top(), 0, HDR_H, LCD_W, 36);
    lv_obj_set_style_bg_color(banner, C_RED, 0);
    lv_obj_set_style_bg_opa(banner, LV_OPA_90, 0);
    banner_lbl = label(banner, &lv_font_montserrat_18, lv_color_white(), "");
    lv_obj_center(banner_lbl);
    lv_obj_remove_flag(banner, LV_OBJ_FLAG_CLICKABLE);   // let touches reach the screen below
    lv_obj_add_flag(banner, LV_OBJ_FLAG_HIDDEN);

    // Short feedback message at the bottom (button presses)
    toast = label(lv_layer_top(), &lv_font_montserrat_18, lv_color_white(), "");
    lv_obj_set_style_bg_color(toast, C_BORDER, 0);
    lv_obj_set_style_bg_opa(toast, LV_OPA_COVER, 0);
    lv_obj_set_style_radius(toast, 8, 0);
    lv_obj_set_style_pad_hor(toast, 16, 0);
    lv_obj_set_style_pad_ver(toast, 8, 0);
    lv_obj_align(toast, LV_ALIGN_BOTTOM_MID, 0, -16);
    lv_obj_add_flag(toast, LV_OBJ_FLAG_HIDDEN);
}

static void toast_hide(lv_timer_t *t)
{
    lv_obj_add_flag(toast, LV_OBJ_FLAG_HIDDEN);
    lv_timer_pause(t);
}

static void show_toast(const char *msg)
{
    static lv_timer_t *t;
    if (!t) t = lv_timer_create(toast_hide, 1500, NULL);
    lv_label_set_text(toast, msg);
    lv_obj_align(toast, LV_ALIGN_BOTTOM_MID, 0, -16);
    lv_obj_remove_flag(toast, LV_OBJ_FLAG_HIDDEN);
    lv_timer_reset(t);
    lv_timer_resume(t);
}

// ── Pantalla Estado ─────────────────────────────────────────────────────────
static void build_status(void)
{
    scr_status = screen();
    const int y0 = HDR_H + 10, ch = 262;

    // Boya
    lv_obj_t *b = card(scr_status, 10, y0, 385, ch, "BOYA");
    lbl_seq = label(b, &lv_font_montserrat_14, C_LABEL, "seq --");
    lv_obj_align(lbl_seq, LV_ALIGN_TOP_RIGHT, 0, 0);

    arc_batt = lv_arc_create(b);
    lv_obj_set_size(arc_batt, 160, 160);
    lv_obj_set_pos(arc_batt, 0, 26);
    lv_arc_set_rotation(arc_batt, 135);
    lv_arc_set_bg_angles(arc_batt, 0, 270);
    lv_arc_set_range(arc_batt, 0, 100);
    lv_obj_remove_style(arc_batt, NULL, LV_PART_KNOB);
    lv_obj_remove_flag(arc_batt, LV_OBJ_FLAG_CLICKABLE);
    lv_obj_set_style_arc_width(arc_batt, 14, LV_PART_MAIN);
    lv_obj_set_style_arc_width(arc_batt, 14, LV_PART_INDICATOR);
    lv_obj_set_style_arc_color(arc_batt, C_OFF, LV_PART_MAIN);
    lbl_batt = label(arc_batt, &lv_font_montserrat_32, C_TEXT, "--%");
    lv_obj_align(lbl_batt, LV_ALIGN_CENTER, 0, -6);
    lv_obj_t *bl = label(arc_batt, &lv_font_montserrat_14, C_LABEL, "BATERIA");
    lv_obj_align(bl, LV_ALIGN_CENTER, 0, 24);

    lbl_rssi = kv_row(b, 190, 26, "RSSI");
    for (int i = 0; i < 4; i++) {
        int hh = 8 + i * 6;
        sig_bars[i] = box(b, 310 + i * 10, 64 - hh, 7, hh);
        lv_obj_set_style_radius(sig_bars[i], 2, 0);
    }
    lbl_loss = kv_row(b, 190, 80, "PERDIDAS");
    lbl_buoy_up = kv_row(b, 190, 134, "UPTIME");
    lbl_last_rx = kv_row(b, 0, 194, "ULTIMO PAQUETE");

    alarm_box = box(b, 190, 194, 171, 44);
    lv_obj_set_style_bg_color(alarm_box, C_RED, 0);
    lv_obj_set_style_radius(alarm_box, 8, 0);
    lv_obj_t *al = label(alarm_box, &lv_font_montserrat_18, lv_color_white(), LV_SYMBOL_WARNING " ALARMA");
    lv_obj_center(al);
    lv_obj_add_flag(alarm_box, LV_OBJ_FLAG_HIDDEN);

    // Pi
    lv_obj_t *p = card(scr_status, 405, y0, 385, ch, "RASPBERRY PI 5");
    static const char *names[4] = {"GoPro", "Coral", "Internet", "Tailscale"};
    for (int i = 0; i < 4; i++) {
        chip[i] = box(p, i * 90, 26, 83, 30);
        lv_obj_set_style_radius(chip[i], 15, 0);
        lv_obj_t *l = label(chip[i], &lv_font_montserrat_14, lv_color_white(), names[i]);
        lv_obj_center(l);
    }
    lv_obj_t *fl = label(p, &lv_font_montserrat_14, C_LABEL, "INFERENCIA");
    lv_obj_set_pos(fl, 0, 72);
    lbl_fps = label(p, &lv_font_montserrat_48, C_ACCENT, "--");
    lv_obj_set_pos(lbl_fps, 0, 90);
    lv_obj_t *fu = label(p, &lv_font_montserrat_18, C_LABEL, "fps");
    lv_obj_align_to(fu, lbl_fps, LV_ALIGN_OUT_RIGHT_BOTTOM, 8, -8);

    lbl_det = kv_row(p, 200, 72, "DETECCIONES");
    lv_obj_set_style_text_font(lbl_det, &lv_font_montserrat_48, 0);

    lv_obj_t *tl = label(p, &lv_font_montserrat_14, C_LABEL, "TEMPERATURA CPU");
    lv_obj_set_pos(tl, 0, 170);
    bar_temp = lv_bar_create(p);
    lv_obj_set_size(bar_temp, 260, 16);
    lv_obj_set_pos(bar_temp, 0, 200);
    lv_bar_set_range(bar_temp, 30, 90);
    lv_obj_set_style_bg_color(bar_temp, C_OFF, LV_PART_MAIN);
    lbl_temp = label(p, &lv_font_montserrat_24, C_TEXT, "--");
    lv_obj_set_pos(lbl_temp, 275, 194);

    // Historia: RSSI (eje izq) + fps inferencia (eje der)
    lv_obj_t *c = card(scr_status, 10, y0 + ch + 10, 780, LCD_H - (y0 + ch + 10) - 10, "HISTORIAL 60 s");
    lv_obj_t *lg1 = label(c, &lv_font_montserrat_14, C_ACCENT, LV_SYMBOL_MINUS " RSSI boya (-100..-30 dBm)");
    lv_obj_align(lg1, LV_ALIGN_TOP_RIGHT, -200, 0);
    lv_obj_t *lg2 = label(c, &lv_font_montserrat_14, C_AMBER, LV_SYMBOL_MINUS " fps (0..30)");
    lv_obj_align(lg2, LV_ALIGN_TOP_RIGHT, 0, 0);
    chart = lv_chart_create(c);
    lv_obj_set_pos(chart, 0, 22);
    lv_obj_set_size(chart, 754, 82);
    lv_chart_set_type(chart, LV_CHART_TYPE_LINE);
    lv_chart_set_point_count(chart, 60);
    lv_chart_set_div_line_count(chart, 3, 0);
    lv_chart_set_range(chart, LV_CHART_AXIS_PRIMARY_Y, -100, -30);
    lv_chart_set_range(chart, LV_CHART_AXIS_SECONDARY_Y, 0, 30);
    lv_chart_set_update_mode(chart, LV_CHART_UPDATE_MODE_SHIFT);
    lv_obj_set_style_bg_opa(chart, LV_OPA_TRANSP, 0);
    lv_obj_set_style_border_width(chart, 0, 0);
    lv_obj_set_style_pad_all(chart, 0, 0);
    lv_obj_set_style_line_color(chart, C_BORDER, LV_PART_MAIN);
    lv_obj_set_style_line_width(chart, 2, LV_PART_ITEMS);
    lv_obj_set_style_size(chart, 0, 0, LV_PART_INDICATOR);
    ser_rssi = lv_chart_add_series(chart, C_ACCENT, LV_CHART_AXIS_PRIMARY_Y);
    ser_fps = lv_chart_add_series(chart, C_AMBER, LV_CHART_AXIS_SECONDARY_Y);
}

// ── Pantalla Video ──────────────────────────────────────────────────────────
// Video buttons: will become TOUCH_CMD frames to the Pi; for now they log + show a toast.
enum { BTN_ESTADO, BTN_CAPTURA, BTN_DETECCION, BTN_LUZ, BTN_DETENER };

static void vid_btn_cb(lv_event_t *e)
{
    lv_obj_t *b = lv_event_get_current_target(e);
    int id = (int)(intptr_t)lv_event_get_user_data(e);
    switch (id) {
    case BTN_ESTADO: go(scr_status); return;
    case BTN_CAPTURA: show_toast(LV_SYMBOL_IMAGE "  Captura solicitada"); break;
    case BTN_DETECCION: {
        bool on = lv_obj_has_state(b, LV_STATE_CHECKED);
        lv_label_set_text(lv_obj_get_child(b, 0), on ? LV_SYMBOL_EYE_OPEN "  Deteccion ON" : LV_SYMBOL_EYE_CLOSE "  Deteccion OFF");
        lv_obj_set_style_bg_color(b, on ? lv_color_hex(0x238636) : C_OFF, 0);
        show_toast(on ? "Deteccion activada" : "Deteccion desactivada");
        break;
    }
    case BTN_LUZ: show_toast(LV_SYMBOL_CHARGE "  Luz"); break;
    case BTN_DETENER: show_toast(LV_SYMBOL_STOP "  Detener enviado"); break;
    }
    ESP_LOGI(TAG, "boton %d", id);
}

static lv_obj_t *vid_button(lv_obj_t *p, int y, const char *txt, lv_color_t c, int id)
{
    lv_obj_t *b = lv_button_create(p);
    lv_obj_set_pos(b, 0, y);
    lv_obj_set_size(b, 280, 62);
    lv_obj_set_style_bg_color(b, c, 0);
    lv_obj_set_style_bg_color(b, lv_color_lighten(c, 60), LV_STATE_PRESSED);
    lv_obj_set_style_radius(b, 10, 0);
    lv_obj_set_style_shadow_width(b, 0, 0);
    lv_obj_t *l = label(b, &lv_font_montserrat_18, lv_color_white(), txt);
    lv_obj_center(l);
    lv_obj_add_event_cb(b, vid_btn_cb, id == BTN_DETECCION ? LV_EVENT_VALUE_CHANGED : LV_EVENT_CLICKED, (void *)(intptr_t)id);
    return b;
}

static void build_video(void)
{
    scr_video = screen();
    const int vx = 10, vy = HDR_H + 10;

    // Placeholder for the 480x270 JPEG window (real frames will be pushed straight to the panel here)
    vid_box = box(scr_video, vx, vy, VID_W, VID_H);
    lv_obj_set_style_bg_color(vid_box, lv_color_hex(0x10324A), 0);
    lv_obj_set_style_bg_grad_color(vid_box, lv_color_hex(0x05080C), 0);
    lv_obj_set_style_bg_grad_dir(vid_box, LV_GRAD_DIR_VER, 0);
    lv_obj_set_style_border_color(vid_box, C_BORDER, 0);
    lv_obj_set_style_border_width(vid_box, 1, 0);
    lv_obj_t *nv = label(vid_box, &lv_font_montserrat_18, C_LABEL, LV_SYMBOL_IMAGE "  480 x 270");
    lv_obj_center(nv);

    vid_det = box(vid_box, 260, 90, 120, 90);
    lv_obj_set_style_bg_opa(vid_det, LV_OPA_TRANSP, 0);
    lv_obj_set_style_border_color(vid_det, C_RED, 0);
    lv_obj_set_style_border_width(vid_det, 3, 0);
    vid_det_lbl = label(vid_box, &lv_font_montserrat_14, lv_color_white(), "fuga 0.87");
    lv_obj_set_style_bg_color(vid_det_lbl, C_RED, 0);
    lv_obj_set_style_bg_opa(vid_det_lbl, LV_OPA_COVER, 0);
    lv_obj_set_style_pad_hor(vid_det_lbl, 4, 0);

    lbl_vid_stats = label(scr_video, &lv_font_montserrat_18, C_TEXT, "");
    lv_obj_set_pos(lbl_vid_stats, vx, vy + VID_H + 14);
    lbl_vid_dets = label(scr_video, &lv_font_montserrat_14, C_LABEL, "");
    lv_obj_set_pos(lbl_vid_dets, vx, vy + VID_H + 44);

    lv_obj_t *side = box(scr_video, 505, vy, 285, LCD_H - vy - 10);
    lv_obj_set_style_bg_opa(side, LV_OPA_TRANSP, 0);
    vid_button(side, 0, LV_SYMBOL_HOME "  Estado", C_OFF, BTN_ESTADO);
    vid_button(side, 74, LV_SYMBOL_IMAGE "  Captura", lv_color_hex(0x1F6FEB), BTN_CAPTURA);
    lv_obj_t *det = vid_button(side, 148, LV_SYMBOL_EYE_OPEN "  Deteccion ON", lv_color_hex(0x238636), BTN_DETECCION);
    lv_obj_add_flag(det, LV_OBJ_FLAG_CHECKABLE);
    lv_obj_add_state(det, LV_STATE_CHECKED);
    lv_obj_set_style_bg_color(det, lv_color_hex(0x238636), LV_STATE_CHECKED);
    vid_button(side, 222, LV_SYMBOL_CHARGE "  Luz", lv_color_hex(0x6E40C9), BTN_LUZ);
    vid_button(side, 296, LV_SYMBOL_STOP "  Detener", lv_color_hex(0xA4262C), BTN_DETENER);
}

// ── Refresco ────────────────────────────────────────────────────────────────
static void fmt_hms(char *out, size_t n, uint32_t s)
{
    snprintf(out, n, "%02lu:%02lu:%02lu", (unsigned long)(s / 3600), (unsigned long)(s / 60 % 60), (unsigned long)(s % 60));
}

static void set_chip(lv_obj_t *c, bool on) { lv_obj_set_style_bg_color(c, on ? C_GREEN : C_OFF, 0); }

static void refresh(void)
{
    char s[48];
    lv_obj_set_style_bg_color(hdr_pi_led, m.pi_ok ? C_GREEN : C_RED, 0);
    lv_obj_set_style_bg_color(hdr_buoy_led, m.buoy_ok ? C_GREEN : C_RED, 0);
    fmt_hms(s, sizeof s, tick_ms() / 1000);
    lv_label_set_text(hdr_clock, s);

    bool video = lv_screen_active() == scr_video;
    lv_obj_set_style_bg_color(hdr_tab_status, video ? C_PANEL : C_ACCENT, 0);
    lv_obj_set_style_bg_color(hdr_tab_video, video ? C_ACCENT : C_PANEL, 0);

    if (!m.pi_ok || !m.buoy_ok) {
        lv_label_set_text(banner_lbl, !m.pi_ok && !m.buoy_ok ? LV_SYMBOL_WARNING "  PI SIN ENLACE  /  BOYA SIN SENAL"
                                      : !m.pi_ok          ? LV_SYMBOL_WARNING "  PI SIN ENLACE"
                                                          : LV_SYMBOL_WARNING "  BOYA SIN SENAL");
        lv_obj_remove_flag(banner, LV_OBJ_FLAG_HIDDEN);
    } else {
        lv_obj_add_flag(banner, LV_OBJ_FLAG_HIDDEN);
    }

    if (!video) {
        lv_arc_set_value(arc_batt, (int)m.batt);
        lv_obj_set_style_arc_color(arc_batt, level_color(m.batt), LV_PART_INDICATOR);
        lv_label_set_text_fmt(lbl_batt, "%d%%", (int)m.batt);
        lv_label_set_text_fmt(lbl_rssi, "%d dBm", (int)m.rssi);
        int bars = m.rssi > -55 ? 4 : m.rssi > -67 ? 3 : m.rssi > -78 ? 2 : m.rssi > -88 ? 1 : 0;
        for (int i = 0; i < 4; i++)
            lv_obj_set_style_bg_color(sig_bars[i], i < bars ? (bars >= 3 ? C_GREEN : bars == 2 ? C_AMBER : C_RED) : C_OFF, 0);
        snprintf(s, sizeof s, "%.1f %%", m.loss_pct);
        lv_label_set_text(lbl_loss, s);
        lv_obj_set_style_text_color(lbl_loss, m.loss_pct > 5 ? C_RED : m.loss_pct > 1 ? C_AMBER : C_TEXT, 0);
        fmt_hms(s, sizeof s, m.buoy_uptime_s);
        lv_label_set_text(lbl_buoy_up, s);
        snprintf(s, sizeof s, "%.1f s", m.last_rx_s);
        lv_label_set_text(lbl_last_rx, s);
        lv_obj_set_style_text_color(lbl_last_rx, m.buoy_ok ? C_TEXT : C_RED, 0);
        lv_label_set_text_fmt(lbl_seq, "seq %lu", (unsigned long)m.seq);
        if (m.alarm) lv_obj_remove_flag(alarm_box, LV_OBJ_FLAG_HIDDEN);
        else lv_obj_add_flag(alarm_box, LV_OBJ_FLAG_HIDDEN);

        set_chip(chip[0], m.pi_ok && m.gopro);
        set_chip(chip[1], m.pi_ok && m.coral);
        set_chip(chip[2], m.pi_ok && m.internet);
        set_chip(chip[3], m.pi_ok && m.tailscale);
        snprintf(s, sizeof s, m.pi_ok ? "%.1f" : "--", m.infer_fps);
        lv_label_set_text(lbl_fps, s);
        lv_label_set_text_fmt(lbl_det, "%d", m.detections);
        lv_obj_set_style_text_color(lbl_det, m.detections ? C_RED : C_TEXT, 0);
        lv_bar_set_value(bar_temp, (int)m.temp_c, LV_ANIM_OFF);
        lv_obj_set_style_bg_color(bar_temp, m.temp_c > 75 ? C_RED : m.temp_c > 60 ? C_AMBER : C_GREEN, LV_PART_INDICATOR);
        snprintf(s, sizeof s, "%.0f \xC2\xB0" "C", m.temp_c);   // UTF-8 degree sign
        lv_label_set_text(lbl_temp, s);
    } else {
        snprintf(s, sizeof s, "%.1f fps   decode %lu ms", m.video_fps, (unsigned long)m.decode_ms);
        lv_label_set_text(lbl_vid_stats, s);
        lv_label_set_text_fmt(lbl_vid_dets, "Detecciones en cuadro: %d", m.detections);
        bool show = m.detections > 0;
        if (show) {
            int t = tick_ms() / 40;
            int x = 220 + (int)(40 * sinf(t * 0.05f)), y = 80 + (int)(20 * cosf(t * 0.07f));
            lv_obj_set_pos(vid_det, x, y);
            lv_obj_set_pos(vid_det_lbl, x, y - 20);
            lv_obj_remove_flag(vid_det, LV_OBJ_FLAG_HIDDEN);
            lv_obj_remove_flag(vid_det_lbl, LV_OBJ_FLAG_HIDDEN);
        } else {
            lv_obj_add_flag(vid_det, LV_OBJ_FLAG_HIDDEN);
            lv_obj_add_flag(vid_det_lbl, LV_OBJ_FLAG_HIDDEN);
        }
    }
}

// Demo timeline (60 s loop): battery sweeps 100 -> 5 %, Pi link drops at 25-30 s,
// buoy silent at 40-44 s, alarm at 33-37 s, detections at 15-22 s.
static void sim_cb(lv_timer_t *t)
{
    static uint32_t last_chart;
    uint32_t now = tick_ms();
    float ts = (now % 60000) / 1000.0f;

    m.pi_ok = !(ts >= 25 && ts < 30);
    m.buoy_ok = !(ts >= 40 && ts < 44);
    m.batt = 100 - ts * 1.58f;
    m.rssi += ((rand() % 100) - 50) / 25.0f;
    if (m.rssi > -40) m.rssi = -40;
    if (m.rssi < -95) m.rssi = -95;
    m.last_rx_s = m.buoy_ok ? (rand() % 5) / 10.0f : ts - 40;
    if (m.buoy_ok) m.seq = now / 500;
    m.loss_pct = 0.3f + (m.rssi < -80 ? 4.0f : 0);
    m.buoy_uptime_s = now / 1000 + 3600;
    m.alarm = ts >= 33 && ts < 37;
    m.gopro = true;
    m.coral = true;
    m.internet = !(ts >= 45 && ts < 55);
    m.tailscale = m.internet;
    m.infer_fps = 14.5f + 1.5f * sinf(now / 3000.0f);
    m.video_fps = 15.0f;
    m.decode_ms = 9 + rand() % 3;
    m.temp_c = 55 + 12 * sinf(now / 9000.0f);
    m.detections = (ts >= 15 && ts < 22) ? 1 + (int)(ts - 15) / 3 : 0;

    if (now - last_chart >= 1000) {
        last_chart = now;
        lv_chart_set_next_value(chart, ser_rssi, m.buoy_ok ? (int)m.rssi : LV_CHART_POINT_NONE);
        lv_chart_set_next_value(chart, ser_fps, m.pi_ok ? (int)m.infer_fps : LV_CHART_POINT_NONE);
    }
    refresh();
}

// ── Touch ───────────────────────────────────────────────────────────────────
static void indev_cb(lv_indev_t *d, lv_indev_data_t *data)
{
    int x, y;
    if (touch_get(&x, &y)) {
        data->point.x = x;
        data->point.y = y;
        data->state = LV_INDEV_STATE_PRESSED;
    } else {
        data->state = LV_INDEV_STATE_RELEASED;
    }
}

static void pump(int ms)
{
    for (int t = 0; t < ms; t += 10) {
        lv_timer_handler();
        vTaskDelay(pdMS_TO_TICKS(10));
    }
}

// Wait for a press, average the raw point while held, then wait for release.
static void wait_tap(int *rx, int *ry)
{
    int x, y;
    while (!touch_read_raw(&x, &y)) pump(20);
    long sx = 0, sy = 0;
    int n = 0;
    for (int i = 0; i < 15; i++) {
        if (touch_read_raw(&x, &y)) { sx += x; sy += y; n++; }
        pump(20);
    }
    *rx = n ? sx / n : x;
    *ry = n ? sy / n : y;
    for (int quiet = 0; quiet < 10;) {   // 200 ms without touch = released
        quiet = touch_read_raw(&x, &y) ? 0 : quiet + 1;
        pump(20);
    }
}

// 3 targets -> exact affine map raw -> screen; a 4th target checks the error.
static void calibrate(void)
{
    static const int TX[4] = {80, LCD_W - 80, 80, LCD_W - 80}, TY[4] = {80, 80, LCD_H - 80, LCD_H - 80};
    lv_obj_t *s = screen();
    lv_obj_t *msg = label(s, &lv_font_montserrat_24, C_TEXT, "");
    lv_obj_align(msg, LV_ALIGN_CENTER, 0, -20);
    lv_obj_t *sub = label(s, &lv_font_montserrat_18, C_LABEL, "Toca el centro de la cruz con un dedo o un lapiz");
    lv_obj_align(sub, LV_ALIGN_CENTER, 0, 20);
    lv_obj_t *hl = box(s, 0, 0, 40, 3), *vl = box(s, 0, 0, 3, 40);
    lv_obj_set_style_bg_color(hl, C_ACCENT, 0);
    lv_obj_set_style_bg_color(vl, C_ACCENT, 0);
    lv_obj_add_flag(header, LV_OBJ_FLAG_HIDDEN);
    lv_screen_load(s);

    for (int attempt = 1;; attempt++) {
        int rx[4], ry[4];
        for (int i = 0; i < 4; i++) {
            lv_label_set_text_fmt(msg, "Calibracion del touch: punto %d de 4", i + 1);
            lv_obj_set_pos(hl, TX[i] - 20, TY[i] - 1);
            lv_obj_set_pos(vl, TX[i] - 1, TY[i] - 20);
            pump(300);
            wait_tap(&rx[i], &ry[i]);
            ESP_LOGI(TAG, "cal %d: raw %d,%d -> %d,%d", i + 1, rx[i], ry[i], TX[i], TY[i]);
        }
        // Solve [rx ry 1] * [a b c]' = target for points 0..2 (Cramer)
        float det = (float)rx[0] * (ry[1] - ry[2]) - ry[0] * (rx[1] - rx[2]) + (rx[1] * ry[2] - rx[2] * ry[1]);
        if (det != 0) {
            float m[6];
            for (int k = 0; k < 2; k++) {
                const int *T = k ? TY : TX;
                float t0 = T[0], t1 = T[1], t2 = T[2];
                m[k * 3 + 0] = (t0 * (ry[1] - ry[2]) - ry[0] * (t1 - t2) + (t1 * ry[2] - t2 * ry[1])) / det;
                m[k * 3 + 1] = (rx[0] * (t1 - t2) - t0 * (rx[1] - rx[2]) + (rx[1] * t2 - rx[2] * t1)) / det;
                m[k * 3 + 2] = (rx[0] * (ry[1] * t2 - ry[2] * t1) - ry[0] * (rx[1] * t2 - rx[2] * t1) + t0 * (rx[1] * ry[2] - rx[2] * ry[1])) / det;
            }
            float ex = m[0] * rx[3] + m[1] * ry[3] + m[2] - TX[3], ey = m[3] * rx[3] + m[4] * ry[3] + m[5] - TY[3];
            int err = (int)sqrtf(ex * ex + ey * ey);
            ESP_LOGI(TAG, "cal check error %d px (attempt %d)", err, attempt);
            if (err <= 25 || attempt >= 3) {
                touch_set_cal(m);
                break;
            }
            lv_label_set_text_fmt(sub, "Error de %d px, repitamos con mas cuidado", err);
        }
    }
    lv_obj_remove_flag(header, LV_OBJ_FLAG_HIDDEN);
    lv_screen_load(scr_status);
    lv_obj_delete(s);
    refresh();
}

static void lvgl_task(void *arg)
{
    // Calibrate on first boot, or when the screen is held while powering on
    int x, y;
    if (!touch_has_cal() || touch_read_raw(&x, &y)) calibrate();
    while (1) {
        uint32_t wait = lv_timer_handler();
        vTaskDelay(pdMS_TO_TICKS(wait < 5 ? 5 : wait > 30 ? 30 : wait));
    }
}

void ui_start(void)
{
    lv_init();
    lv_tick_set_cb(tick_ms);
    lv_display_t *d = lv_display_create(LCD_W, LCD_H);
    size_t sz = LCD_W * DRAW_ROWS * 2;
    void *b1 = display_alloc(sz, false), *b2 = display_alloc(sz, false);
    if (!b1 || !b2) { ESP_LOGE(TAG, "draw buffers"); return; }
    lv_display_set_buffers(d, b1, b2, sz, LV_DISPLAY_RENDER_MODE_PARTIAL);
    lv_display_set_flush_cb(d, flush_cb);
    lv_display_add_event_cb(d, rounder_cb, LV_EVENT_INVALIDATE_AREA, NULL);

    lv_indev_t *ti = lv_indev_create();
    lv_indev_set_type(ti, LV_INDEV_TYPE_POINTER);
    lv_indev_set_read_cb(ti, indev_cb);

    m.rssi = -62;
    build_header();
    build_status();
    build_video();
    lv_screen_load(scr_status);
    if (UI_SIM_DATA) {
        sim_cb(NULL);
        lv_timer_create(sim_cb, 250, NULL);
    }

    xTaskCreatePinnedToCore(lvgl_task, "lvgl", 8192, NULL, 4, NULL, 1);
    ESP_LOGI(TAG, "UI up");
}
