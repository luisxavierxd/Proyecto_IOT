idf_component_register(
    SRCS "main.c" "display.c" "patterns.c" "ui.c" "pintest.c" "touch.c"
    INCLUDE_DIRS "."
    REQUIRES esp_lcd esp_timer driver esp_psram nvs_flash)
