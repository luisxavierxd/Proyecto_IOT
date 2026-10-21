// Video de la GoPro en la pantalla Video: la Pi manda cuadros JPEG por el CH343 (ver enlace_pi.cpp)
// y aquí se decodifican con JPEGDEC a RGB565 en PSRAM, con dos búferes: mientras LVGL muestra uno,
// el siguiente cuadro se decodifica en el otro.
#include <Arduino.h>
#include <JPEGDEC.h>
#include "estado.h"
#include "ui.h"

#define SIN_VIDEO_MS 2000   // sin cuadros este tiempo → se quita la imagen y vuelve el letrero "Sin video"

static JPEGDEC jpeg;
static uint16_t *buf[2];
static int atras = 0;        // búfer donde se decodifica (el otro es el que se ve)
static int ancho, alto;
static uint32_t ultimo_cuadro = 0, cuadros_seg = 0, inicio_seg = 0;
static bool mostrando = false;

// JPEGDEC entrega el cuadro por bloques: se copian al búfer de atrás
static int dibujar(JPEGDRAW *d)
{
    uint16_t *dst = buf[atras];
    int w = min(d->iWidth, ancho - d->x);
    for (int y = 0; y < d->iHeight && d->y + y < alto && w > 0; y++)
        memcpy(dst + (d->y + y) * ancho + d->x, d->pPixels + y * d->iWidth, w * 2);
    return 1;
}

bool video_cuadro(const uint8_t *datos, size_t n)
{
    if (!buf[0]) {
        for (int i = 0; i < 2; i++) buf[i] = (uint16_t *)heap_caps_malloc(VIDEO_ANCHO * VIDEO_ALTO * 2, MALLOC_CAP_SPIRAM);
        if (!buf[0] || !buf[1]) {
            Serial.println("video: no hay PSRAM para los buferes");
            return false;
        }
    }
    uint32_t t0 = millis();
    if (!jpeg.openRAM((uint8_t *)datos, n, dibujar)) return false;
    ancho = jpeg.getWidth();
    alto = jpeg.getHeight();
    if (ancho > VIDEO_ANCHO || alto > VIDEO_ALTO) {
        jpeg.close();
        Serial.printf("video: cuadro de %dx%d no cabe en %dx%d\n", ancho, alto, VIDEO_ANCHO, VIDEO_ALTO);
        return false;
    }
    jpeg.setPixelType(RGB565_LITTLE_ENDIAN);   // el formato nativo de LVGL
    bool ok = jpeg.decode(0, 0, 0);
    jpeg.close();
    estado.decode_ms = millis() - t0;
    if (!ok) return false;

    ui_video_mostrar(buf[atras], ancho, alto);
    atras ^= 1;
    mostrando = true;
    ultimo_cuadro = millis();
    cuadros_seg++;
    return true;
}

void video_revisar()
{
    uint32_t ahora = millis();
    if (ahora - inicio_seg >= 1000) {
        estado.fps_video = cuadros_seg * 1000.0f / (ahora - inicio_seg);
        cuadros_seg = 0;
        inicio_seg = ahora;
    }
    if (mostrando && ahora - ultimo_cuadro > SIN_VIDEO_MS) {
        mostrando = false;
        estado.fps_video = 0;
        ui_video_sin_senal();
    }
}
