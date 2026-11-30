import { describe, expect, it } from "vitest";
import { detectorLabel, parseDetecciones, parseEstado } from "./video";

describe("estado de la cámara", () => {
  it("lee el JSON de /estado", () => {
    const e = parseEstado({
      conectada: true,
      fps: 14.7,
      ancho: 432,
      alto: 240,
      detector: "coral",
      detecciones: [
        { clase: "fuga", score: 0.4, x: 0.1, y: 0.2, w: 0.3, h: 0.4 },
        { clase: "fuga", score: 0.9, x: 0.5, y: 0.5, w: 1.2, h: 0.1 },
      ],
      fotos: 3,
    });
    expect(e.conectada).toBe(true);
    expect(e.fps).toBe(14.7);
    expect(e.detector).toBe("coral");
    expect(e.detecciones.map((d) => d.score)).toEqual([0.9, 0.4]); // la más segura primero
    expect(e.detecciones[0].w).toBe(1); // recortada a 0..1
    expect(e.fotos).toBe(3);
  });

  it("basura o vacío → sin señal, sin errores", () => {
    for (const raw of [null, "x", 42, {}, { conectada: "true", detecciones: [null, 3] }]) {
      const e = parseEstado(raw);
      expect(e.conectada).toBe(false);
      expect(e.detecciones).toEqual([]);
      expect(e.detector).toBe("sin modelo");
      expect(e.ancho).toBe(432);
    }
  });

  it("nombre del detector", () => {
    expect(detectorLabel("coral")).toBe("Coral");
    expect(detectorLabel("cpu")).toBe("CPU");
    expect(detectorLabel("sin modelo")).toBe("Sin modelo");
    expect(detectorLabel("otro")).toBe("otro");
  });
});

describe("detecciones para dibujar encima del video", () => {
  it("valida, recorta a 0..1 y ordena", () => {
    const d = parseDetecciones([
      { clase: "hoyo", score: 0.55, x: 0.5, y: 0.5, w: 0.07, h: 0.12 },
      { clase: "hoyo", score: 0.8, x: -0.1, y: 0.2, w: 0.1, h: 0.1 },
      null,
      "x",
    ]);
    expect(d.map((x) => x.score)).toEqual([0.8, 0.55]);
    expect(d[0].x).toBe(0);
  });

  it("basura → lista vacía", () => {
    for (const raw of [null, undefined, 3, "x", {}]) expect(parseDetecciones(raw)).toEqual([]);
  });

  it("etiquetas de los detectores nuevos", () => {
    expect(detectorLabel("filtro")).toBe("Filtro");
    expect(detectorLabel("sin coral")).toBe("Sin Coral");
  });
});
