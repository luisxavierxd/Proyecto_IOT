import { describe, expect, it } from "vitest";
import { areaPoligono, candidatos, envolvente, FiltroHoyos, manchas, perimetro } from "./filtro";

const W = 432, H = 240;

/** Imagen RGBA de fondo `base` con figuras pintadas por una función (x, y) → valor o null. */
function imagen(base: number, pinta: (x: number, y: number) => number | null): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const v = pinta(x, y) ?? base;
      const o = (y * W + x) * 4;
      rgba[o] = rgba[o + 1] = rgba[o + 2] = v;
      rgba[o + 3] = 255;
    }
  return rgba;
}

const disco = (cx: number, cy: number, r: number, v: number) => (x: number, y: number) =>
  Math.hypot(x - cx, y - cy) <= r ? v : null;

describe("filtro de hoyos (puerto de filtro_hoyos.py)", () => {
  it("detecta un hoyo oscuro y redondo sobre la pared clara", () => {
    const d = candidatos(imagen(180, disco(150, 120, 14, 30)), W, H);
    expect(d).toHaveLength(1);
    expect(d[0].clase).toBe("hoyo");
    expect(d[0].score).toBeGreaterThan(0.8);
    const cx = (d[0].x + d[0].w / 2) * W, cy = (d[0].y + d[0].h / 2) * H;
    expect(Math.abs(cx - 150)).toBeLessThan(2);
    expect(Math.abs(cy - 120)).toBeLessThan(2);
  });

  it("no cuenta una línea delgada (grieta)", () => {
    const img = imagen(180, (x, y) => (Math.abs(y - 120) <= 1 && x > 100 && x < 300 ? 40 : null));
    expect(candidatos(img, W, H)).toHaveLength(0);
  });

  it("no cuenta una mancha alargada (raíz)", () => {
    const img = imagen(180, (x, y) => (Math.abs(y - 120) <= 6 && x > 120 && x < 220 ? 50 : null));
    expect(candidatos(img, W, H)).toHaveLength(0);
  });

  it("no cuenta una mancha de poco contraste (humedad)", () => {
    expect(candidatos(imagen(180, disco(200, 120, 16, 160)), W, H)).toHaveLength(0);
  });

  it("no cuenta manchas muy chicas ni muy grandes", () => {
    expect(candidatos(imagen(180, disco(200, 120, 4, 30)), W, H)).toHaveLength(0);
    expect(candidatos(imagen(180, disco(216, 120, 90, 30)), W, H)).toHaveLength(0);
  });

  it("con la imagen oscura busca la fuga clara (luz apagada)", () => {
    const d = candidatos(imagen(20, disco(300, 100, 12, 200)), W, H);
    expect(d).toHaveLength(1);
  });

  it("solo reporta un hoyo que aparece en 3 de los últimos 5 cuadros", () => {
    const con = imagen(180, disco(150, 120, 14, 30));
    const sin = imagen(180, () => null);
    const f = new FiltroHoyos();
    expect(f.detectar(con, W, H)).toHaveLength(0);
    expect(f.detectar(sin, W, H)).toHaveLength(0);
    expect(f.detectar(con, W, H)).toHaveLength(0); // 2 de 3
    expect(f.detectar(con, W, H)).toHaveLength(1); // 3 de 4
  });

  it("mide área, perímetro y envolvente de un cuadrado como OpenCV", () => {
    const m = new Uint8Array(20 * 20);
    for (let y = 5; y < 15; y++) for (let x = 5; x < 15; x++) m[y * 20 + x] = 1;
    const [c] = manchas(m, 20, 20);
    expect(c.pixeles).toHaveLength(100);
    expect(areaPoligono(c.contorno)).toBe(81); // 9×9 entre centros de píxel
    expect(perimetro(c.contorno)).toBe(36);
    expect(areaPoligono(envolvente(c.contorno))).toBe(81);
  });
});
