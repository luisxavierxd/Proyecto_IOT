// La cámara de la boya dentro del tubo simulado: va en el eje del tubo mirando hacia adelante. Para cada
// píxel del cuadro (432×240, la vista previa de la GoPro) se calcula una vez el ángulo y la profundidad del
// punto de la pared que se ve ahí; cada cuadro solo suma el metro de la boya y el giro de la vista.
import { ANCHO_T, LARGO_M, LARGO_T, RADIO_M, TEXEL_M, type Pared, muestra } from "./pared";

export const ANCHO = 432;
export const ALTO = 240;
const FOCAL = ANCHO / 2 / Math.tan((100 / 2) * (Math.PI / 180)); // campo de visión horizontal de ~100°
const PROF_MAX = 9; // m: más allá todo es oscuridad

export interface Tablas {
  /** Ángulo de la pared en texeles (0..ANCHO_T) por píxel. */
  angulo: Float32Array;
  /** Profundidad (m adelante de la boya) por píxel; Infinity en el centro. */
  prof: Float32Array;
}

export function crearTablas(): Tablas {
  const angulo = new Float32Array(ANCHO * ALTO);
  const prof = new Float32Array(ANCHO * ALTO);
  for (let v = 0; v < ALTO; v++)
    for (let u = 0; u < ANCHO; u++) {
      const x = u - ANCHO / 2 + 0.5;
      const y = v - ALTO / 2 + 0.5;
      const rho = Math.hypot(x, y);
      const i = v * ANCHO + u;
      angulo[i] = (((Math.atan2(y, x) / (Math.PI * 2)) * ANCHO_T) % ANCHO_T + ANCHO_T) % ANCHO_T;
      prof[i] = rho > 0 ? (FOCAL * RADIO_M) / rho : Infinity;
    }
  return { angulo, prof };
}

export interface Vista {
  metro: number; // posición de la boya en el tubo
  giro: number; // giro de la vista, radianes
  luz: boolean; // luz de buceo prendida
  tiempo: number; // s, para que el agua se mueva
}

// El agua: la boya flota, así que la franja de abajo del tubo es la superficie del agua
const AGUA_CENTRO = Math.PI / 2;
const AGUA_MEDIO_ANCHO = (34 * Math.PI) / 180;
const AGUA_Y = RADIO_M * Math.cos(AGUA_MEDIO_ANCHO); // m bajo el eje del tubo

/** Pinta el cuadro en `rgba` (ANCHO×ALTO×4). */
export function pintar(p: Pared, t: Tablas, vista: Vista, rgba: Uint8ClampedArray) {
  const giroT = (vista.giro / (Math.PI * 2)) * ANCHO_T;
  for (let i = 0, o = 0; i < ANCHO * ALTO; i++, o += 4) {
    const z = t.prof[i];
    const metro = vista.metro + z;
    let r = 4, g = 6, b = 9; // oscuridad del fondo del tubo
    if (z < PROF_MAX && metro < LARGO_M) {
      const k = muestra(t.angulo[i] + giroT, metro);
      if (k >= 0) {
        // la luz de buceo cae con la distancia; sin luz queda un resplandor tenue
        const caida = vista.luz ? 1.15 / (1 + (z / 0.55) ** 2) : 0.18 / (1 + (z / 0.4) ** 2);
        const l = Math.min(255, bilineal(p, t.angulo[i] + giroT, metro) * Math.min(1, caida));
        const calido = p.tinte[k] === 1;
        r = l * (calido ? 0.92 : 1.0) + 3;
        g = l * (calido ? 0.78 : 0.97) + 5;
        b = l * (calido ? 0.6 : 0.9) + 8;
        // superficie del agua: un plano a la altura AGUA_Y bajo la cámara; se ve en una cuña hacia el fondo
        const ang = ((t.angulo[i] + giroT) / ANCHO_T) * Math.PI * 2;
        const dAgua = Math.abs(Math.atan2(Math.sin(ang - AGUA_CENTRO), Math.cos(ang - AGUA_CENTRO)));
        if (dAgua < AGUA_MEDIO_ANCHO) {
          const yPix = Math.floor(i / ANCHO) - ALTO / 2 + 0.5;
          const xPix = (i % ANCHO) - ANCHO / 2 + 0.5;
          const zw = yPix > 0 ? (FOCAL * AGUA_Y) / yPix : PROF_MAX; // profundidad del agua en ese píxel
          const mw = vista.metro + zw;
          const lado = xPix / Math.max(yPix, 1); // posición a lo ancho del agua
          const onda = Math.sin(mw * 22 + vista.tiempo * 2.6 + Math.sin(lado * 5 + mw * 3) * 1.8);
          const caidaW = 1 / (1 + (zw / 0.7) ** 2);
          const brillo = Math.max(0, onda) ** 8 * 170 * caidaW * (vista.luz ? 1 : 0.2);
          const base = (vista.luz ? 120 : 20) * caidaW;
          const borde = Math.min(1, (AGUA_MEDIO_ANCHO - dAgua) / 0.06);
          r = r * (1 - borde) + (base * 0.16 + brillo * 0.8 + 3) * borde;
          g = g * (1 - borde) + (base * 0.42 + brillo + 6) * borde;
          b = b * (1 - borde) + (base * 0.5 + brillo + 9) * borde;
        }
      }
    } else if (metro >= LARGO_M && z < PROF_MAX) {
      // fin del tubo: una tapa gris
      const caida = vista.luz ? 1.15 / (1 + ((LARGO_M - vista.metro) / 0.55) ** 2) : 0.05;
      r = g = b = 120 * Math.min(1, caida) + 6;
    }
    rgba[o] = r;
    rgba[o + 1] = g;
    rgba[o + 2] = b;
    rgba[o + 3] = 255;
  }
}

/** Brillo de la pared interpolado entre los 4 texeles vecinos (sin pixeles grandes de cerca). */
function bilineal(p: Pared, aTex: number, metro: number): number {
  const fz = metro / TEXEL_M, fa = aTex;
  const z0 = Math.floor(fz), a0 = Math.floor(fa);
  const tz = fz - z0, ta = fa - a0;
  const z1 = Math.min(z0 + 1, LARGO_T - 1);
  const a0m = ((a0 % ANCHO_T) + ANCHO_T) % ANCHO_T, a1m = (a0m + 1) % ANCHO_T;
  const L = p.luz;
  const top = L[z0 * ANCHO_T + a0m] * (1 - ta) + L[z0 * ANCHO_T + a1m] * ta;
  const bot = L[z1 * ANCHO_T + a0m] * (1 - ta) + L[z1 * ANCHO_T + a1m] * ta;
  return top * (1 - tz) + bot * tz;
}

/** Región de interés del detector: pared a menos de ROI_M adelante de la boya, fuera del agua. El fondo del tubo
 * (un círculo oscuro) y los huecos entre las ondas del agua parecen hoyos para el filtro, pero no son pared. */
export const ROI_M = 1.2;
export function enRoi(t: Tablas, vista: Vista, u: number, v: number): { metro: number; angulo: number } | null {
  const w = aPared(t, vista, u, v);
  if (!w || w.metro - vista.metro > ROI_M) return null;
  const dAgua = Math.abs(Math.atan2(Math.sin(w.angulo - AGUA_CENTRO), Math.cos(w.angulo - AGUA_CENTRO)));
  return dAgua < AGUA_MEDIO_ANCHO + 0.05 ? null : w;
}

/** Inversa: de un píxel del cuadro al punto de la pared (metro y ángulo en radianes). null si es el fondo. */
export function aPared(t: Tablas, vista: Vista, u: number, v: number): { metro: number; angulo: number } | null {
  const ui = Math.max(0, Math.min(ANCHO - 1, Math.round(u)));
  const vi = Math.max(0, Math.min(ALTO - 1, Math.round(v)));
  const i = vi * ANCHO + ui;
  const z = t.prof[i];
  if (!Number.isFinite(z) || z >= PROF_MAX) return null;
  const angulo = ((((t.angulo[i] / ANCHO_T) * Math.PI * 2 + vista.giro) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  return { metro: vista.metro + z, angulo };
}
