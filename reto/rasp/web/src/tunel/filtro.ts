// Filtro de hoyos en el navegador: el mismo algoritmo y los mismos números que rasp/video/filtro_hoyos.py
// (el detector que corrió en la Expo), sin OpenCV. Por cada cuadro:
//   1. gris y desenfoque gaussiano 5×5;
//   2. fondo = la imagen muy borrosa (caja de lado min(ancho, alto)/3); oscuridad = fondo − gris
//      (con la imagen oscura, al revés: la fuga se ve clara);
//   3. píxeles con oscuridad > CONTRASTE, limpiados con apertura y cierre (elipse 5×5);
//   4. de cada mancha: área, redondez 4·π·área/perímetro² y relleno (área / envolvente convexa);
//   5. persistencia: solo se reporta si aparece en el mismo lugar en VISTO_EN de los últimos VENTANA cuadros.

export const CONTRASTE = 30;
export const AREA_MIN = 0.0015;
export const AREA_MAX = 0.12;
export const REDONDEZ_MIN = 0.5;
export const RELLENO_MIN = 0.75;
export const OSCURO = 60;
export const VENTANA = 5;
export const VISTO_EN = 3;

export interface Deteccion {
  clase: string;
  score: number;
  x: number; // esquina superior izquierda y tamaño, en fracción del cuadro (0-1)
  y: number;
  w: number;
  h: number;
}

/** Gris como OpenCV (0.299 R + 0.587 G + 0.114 B) desde RGBA. */
export function gris(rgba: Uint8ClampedArray, n: number): Float32Array {
  const g = new Float32Array(n);
  for (let i = 0, o = 0; i < n; i++, o += 4) g[i] = 0.299 * rgba[o] + 0.587 * rgba[o + 1] + 0.114 * rgba[o + 2];
  return g;
}

const refleja = (i: number, n: number) => (i < 0 ? -i : i >= n ? 2 * n - 2 - i : i); // BORDER_REFLECT_101

/** Desenfoque gaussiano 5×5 separable (sigma 1.1, el que OpenCV usa para ksize 5). */
export function gauss5(src: Float32Array, w: number, h: number): Float32Array {
  const s = 1.1;
  const k = [-2, -1, 0, 1, 2].map((d) => Math.exp(-(d * d) / (2 * s * s)));
  const suma = k.reduce((a, b) => a + b, 0);
  const kn = k.map((v) => v / suma);
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let a = 0;
      for (let d = -2; d <= 2; d++) a += kn[d + 2] * src[y * w + refleja(x + d, w)];
      tmp[y * w + x] = a;
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let a = 0;
      for (let d = -2; d <= 2; d++) a += kn[d + 2] * tmp[refleja(y + d, h) * w + x];
      out[y * w + x] = a;
    }
  return out;
}

/** Promedio en una caja de lado `lado` (impar) con imagen integral; los bordes se reflejan. */
export function caja(src: Float32Array, w: number, h: number, lado: number): Float32Array {
  const r = lado >> 1;
  // imagen extendida con reflejo para no sesgar los bordes
  const W = w + 2 * r, H = h + 2 * r;
  const integral = new Float64Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++) {
    let fila = 0;
    const sy = refleja(y - r, h);
    for (let x = 0; x < W; x++) {
      fila += src[sy * w + refleja(x - r, w)];
      integral[(y + 1) * (W + 1) + x + 1] = integral[y * (W + 1) + x + 1] + fila;
    }
  }
  const out = new Float32Array(w * h);
  const area = lado * lado;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const x0 = x, y0 = y, x1 = x + lado, y1 = y + lado; // en coordenadas extendidas
      const s = integral[y1 * (W + 1) + x1] - integral[y0 * (W + 1) + x1] - integral[y1 * (W + 1) + x0] + integral[y0 * (W + 1) + x0];
      out[y * w + x] = s / area;
    }
  return out;
}

// Elipse 5×5 de OpenCV (MORPH_ELLIPSE): solo el centro en la primera y última fila
const ELIPSE: [number, number][] = [];
for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (Math.abs(dy) < 2 || dx === 0) ELIPSE.push([dx, dy]);

function erosion(m: Uint8Array, w: number, h: number): Uint8Array {
  const o = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let v = 1;
      for (const [dx, dy] of ELIPSE) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue; // borde: no cuenta (como el valor por omisión de OpenCV)
        if (!m[yy * w + xx]) { v = 0; break; }
      }
      o[y * w + x] = v;
    }
  return o;
}

function dilatacion(m: Uint8Array, w: number, h: number): Uint8Array {
  const o = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let v = 0;
      for (const [dx, dy] of ELIPSE) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        if (m[yy * w + xx]) { v = 1; break; }
      }
      o[y * w + x] = v;
    }
  return o;
}

export const apertura = (m: Uint8Array, w: number, h: number) => dilatacion(erosion(m, w, h), w, h);
export const cierre = (m: Uint8Array, w: number, h: number) => erosion(dilatacion(m, w, h), w, h);

export interface Mancha {
  pixeles: number[];
  contorno: [number, number][];
  x0: number; y0: number; x1: number; y1: number;
}

// vecinos en el orden de las manecillas del reloj empezando a la derecha (para seguir el borde)
const VEC: [number, number][] = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];

/** Manchas conectadas (8 vecinos) con su contorno exterior (seguimiento de borde de Moore). */
export function manchas(m: Uint8Array, w: number, h: number): Mancha[] {
  const etiqueta = new Int32Array(w * h);
  const res: Mancha[] = [];
  const en = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && m[y * w + x] === 1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (!m[y * w + x] || etiqueta[y * w + x]) continue;
      const id = res.length + 1;
      const pix: number[] = [];
      const pila = [y * w + x];
      etiqueta[y * w + x] = id;
      let x0 = x, y0 = y, x1 = x, y1 = y;
      while (pila.length) {
        const p = pila.pop()!;
        pix.push(p);
        const px = p % w, py = (p - px) / w;
        if (px < x0) x0 = px; if (px > x1) x1 = px; if (py < y0) y0 = py; if (py > y1) y1 = py;
        for (const [dx, dy] of VEC) {
          const qx = px + dx, qy = py + dy;
          if (en(qx, qy) && !etiqueta[qy * w + qx]) { etiqueta[qy * w + qx] = id; pila.push(qy * w + qx); }
        }
      }
      // contorno: empieza en el primer píxel (arriba a la izquierda), que tiene el fondo a su izquierda
      const contorno: [number, number][] = [[x, y]];
      if (pix.length > 1) {
        let cx = x, cy = y, dir = 6; // venimos "de arriba"
        for (let pasos = 0; pasos < 4 * pix.length + 8; pasos++) {
          let encontrado = false;
          for (let k = 0; k < 8; k++) {
            const d = (dir + 6 + k) % 8; // girar a la izquierda y barrer en el sentido del reloj
            const nx = cx + VEC[d][0], ny = cy + VEC[d][1];
            if (en(nx, ny)) { cx = nx; cy = ny; dir = d; encontrado = true; break; }
          }
          if (!encontrado || (cx === x && cy === y)) break;
          contorno.push([cx, cy]);
        }
      }
      res.push({ pixeles: pix, contorno, x0, y0, x1, y1 });
    }
  return res;
}

/** Área de un polígono (fórmula del agujeta), como cv2.contourArea. */
export function areaPoligono(pts: [number, number][]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % pts.length];
    s += ax * by - bx * ay;
  }
  return Math.abs(s) / 2;
}

/** Perímetro cerrado, como cv2.arcLength(c, True). */
export function perimetro(pts: [number, number][]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % pts.length];
    s += Math.hypot(bx - ax, by - ay);
  }
  return s;
}

/** Envolvente convexa (cadena monótona de Andrew). */
export function envolvente(pts: [number, number][]): [number, number][] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cruz = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const abajo: [number, number][] = [];
  for (const q of p) { while (abajo.length >= 2 && cruz(abajo[abajo.length - 2], abajo[abajo.length - 1], q) <= 0) abajo.pop(); abajo.push(q); }
  const arriba: [number, number][] = [];
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (arriba.length >= 2 && cruz(arriba[arriba.length - 2], arriba[arriba.length - 1], q) <= 0) arriba.pop(); arriba.push(q); }
  return abajo.slice(0, -1).concat(arriba.slice(0, -1));
}

function pegados(a: Deteccion, b: Deteccion) {
  const dx = a.x + a.w / 2 - (b.x + b.w / 2), dy = a.y + a.h / 2 - (b.y + b.h / 2);
  return Math.hypot(dx, dy) < Math.max(a.w, a.h, b.w, b.h) * 1.5;
}

function cerca(a: Deteccion, b: Deteccion) {
  const dx = a.x + a.w / 2 - (b.x + b.w / 2), dy = a.y + a.h / 2 - (b.y + b.h / 2);
  return Math.hypot(dx, dy) < Math.max(a.w, a.h) / 2;
}

/** Hoyos en un solo cuadro, sin persistencia. */
export function candidatos(rgba: Uint8ClampedArray, w: number, h: number): Deteccion[] {
  const n = w * h;
  const g = gauss5(gris(rgba, n), w, h);
  const lado = Math.floor(Math.min(w, h) / 3) | 1;
  const fondo = caja(g, w, h, lado);
  let suma = 0;
  for (let i = 0; i < n; i++) suma += g[i];
  const invertido = suma / n < OSCURO;
  const osc = new Float32Array(n);
  const mask = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const d = invertido ? g[i] - fondo[i] : fondo[i] - g[i];
    osc[i] = d > 0 ? d : 0;
    mask[i] = osc[i] > CONTRASTE ? 1 : 0;
  }
  const limpia = cierre(apertura(mask, w, h), w, h);
  const res: Deteccion[] = [];
  for (const mm of manchas(limpia, w, h)) {
    const area = areaPoligono(mm.contorno);
    if (area < AREA_MIN * n || area > AREA_MAX * n) continue;
    const per = perimetro(mm.contorno);
    const redondez = per ? (4 * Math.PI * area) / (per * per) : 0;
    const relleno = area / Math.max(areaPoligono(envolvente(mm.contorno)), 1);
    if (redondez < REDONDEZ_MIN || relleno < RELLENO_MIN) continue;
    let c = 0;
    for (const p of mm.pixeles) c += osc[p];
    const contraste = c / mm.pixeles.length;
    const score = Math.round(Math.min(1, 0.5 * redondez + 0.5 * Math.min(1, contraste / 100)) * 1000) / 1000;
    res.push({ clase: "hoyo", score, x: mm.x0 / w, y: mm.y0 / h, w: (mm.x1 - mm.x0 + 1) / w, h: (mm.y1 - mm.y0 + 1) / h });
  }
  const unicos: Deteccion[] = [];
  for (const d of res.sort((a, b) => b.score - a.score)) if (!unicos.some((u) => pegados(d, u))) unicos.push(d);
  return unicos;
}

/** El filtro con memoria de los últimos cuadros (persistencia), como FiltroHoyos.detectar. */
export class FiltroHoyos {
  private historial: Deteccion[][] = [];

  detectar(rgba: Uint8ClampedArray, w: number, h: number): Deteccion[] {
    const actuales = candidatos(rgba, w, h);
    this.historial.push(actuales);
    if (this.historial.length > VENTANA) this.historial.shift();
    return actuales.filter((d) => this.historial.reduce((n, cuadro) => n + (cuadro.some((o) => cerca(d, o)) ? 1 : 0), 0) >= VISTO_EN);
  }
}
