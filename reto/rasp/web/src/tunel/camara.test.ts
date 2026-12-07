import { describe, expect, it } from "vitest";
import { aPared, ALTO, ANCHO, crearTablas, enRoi, ROI_M } from "./camara";
import { RADIO_M } from "./pared";

describe("cámara dentro del tubo", () => {
  const t = crearTablas();
  const vista = { metro: 10, giro: 0, luz: true, tiempo: 0 };

  it("el centro del cuadro es el fondo del tubo (sin pared)", () => {
    expect(aPared(t, vista, ANCHO / 2 - 0.5, ALTO / 2 - 0.5)).toBeNull();
  });

  it("un píxel a la derecha ve la pared a la derecha (ángulo 0), más cerca mientras más al borde", () => {
    const lejos = aPared(t, vista, ANCHO / 2 + 40, ALTO / 2)!;
    const cerca = aPared(t, vista, ANCHO - 1, ALTO / 2)!;
    expect(lejos.metro).toBeGreaterThan(cerca.metro);
    expect(cerca.metro).toBeGreaterThan(vista.metro);
    expect(Math.min(cerca.angulo, Math.PI * 2 - cerca.angulo)).toBeLessThan(0.02);
    expect(cerca.metro - vista.metro).toBeLessThan(RADIO_M);
  });

  it("el giro de la vista se suma al ángulo de la pared", () => {
    const a = aPared(t, vista, ANCHO - 1, ALTO / 2)!;
    const b = aPared(t, { ...vista, giro: 1 }, ANCHO - 1, ALTO / 2)!;
    expect(b.angulo - a.angulo).toBeCloseTo(1, 2);
  });

  it("la región de interés deja fuera el agua (abajo) y la pared lejana", () => {
    expect(enRoi(t, vista, ANCHO / 2, ALTO - 1)).toBeNull(); // abajo al centro: agua
    expect(enRoi(t, vista, ANCHO / 2, 0)).not.toBeNull(); // arriba: pared cercana
    const lejos = aPared(t, vista, ANCHO / 2 + 12, ALTO / 2)!;
    expect(lejos.metro - vista.metro).toBeGreaterThan(ROI_M);
    expect(enRoi(t, vista, ANCHO / 2 + 12, ALTO / 2)).toBeNull();
  });
});
