#pragma once
// Sensores de la boya: MPU6050 (acelerómetro + giroscopio), HMC5883L o QMC5883L (magnetómetro) y sonda TDS analógica.
#include <Arduino.h>

struct Lecturas {
    bool imu_ok = false, mag_ok = false, tds_ok = false;
    bool mag_calibrado = false;   // ya se giró la boya lo suficiente para conocer el offset del magnetómetro
    float distancia_m = 0, velocidad_ms = 0, rumbo_deg = 0;
    float tds_ppm = 0, tds_mv = 0;
    float ax = 0, ay = 0, az = 0;   // aceleración en g (para el log)
    bool quieta = false;            // la odometría la detecta quieta (no suma distancia)
};

extern Lecturas lect;

void sensores_iniciar(int sda, int scl, int pin_tds);
void sensores_actualizar();          // llamar lo más seguido posible: muestrea la IMU a 100 Hz y el TDS a 10 Hz
void sensores_reiniciar_distancia();
