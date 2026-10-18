#pragma once
#include <stdint.h>
#include <stddef.h>
#include <stdbool.h>

void display_init(uint32_t pclk_hz);
void display_diag(uint32_t pclk_hz);   // register read-back + bit-bang fills
// Blocking push of a w*h RGB565 block at (x, y). Buffer must come from display_alloc().
void display_push(int x, int y, int w, int h, const void *px);
// Async push: done_cb runs from ISR context when the DMA finishes.
void display_push_async(int x, int y, int w, int h, const void *px, void (*done_cb)(void *), void *arg);
void *display_alloc(size_t bytes, bool psram);
