#pragma once
#include <stdbool.h>

// XPT2046 resistive touch over SPI2 + PENIRQ. Raw readings are mapped to screen pixels with an
// affine calibration (handles swapped / mirrored axes) stored in NVS.
void touch_init(void);
bool touch_read_raw(int *x, int *y);     // averaged raw 12-bit sample, false if not pressed
bool touch_get(int *sx, int *sy);        // calibrated screen coordinates, false if not pressed
bool touch_has_cal(void);
void touch_set_cal(const float m[6]);    // xs = m0*xr + m1*yr + m2 ; ys = m3*xr + m4*yr + m5 (saved to NVS)
