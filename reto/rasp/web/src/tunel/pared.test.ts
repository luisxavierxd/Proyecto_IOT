import { describe, expect, it } from "vitest";
import { crearPared, LARGO_M } from "./pared";

describe("pared del tubo simulado", () => {
  it("la misma semilla da el mismo tubo", () => {
    const a = crearPared(7), b = crearPared(7);
    expect(a.hoyos).toEqual(b.hoyos);
    expect(a.luz).toEqual(b.luz);
    expect(crearPared(8).hoyos).not.toEqual(a.hoyos);
  });

  it("pone 8 hoyos dentro del tubo, separados al menos 2 m y fuera del agua", () => {
    const { hoyos } = crearPared(7);
    expect(hoyos).toHaveLength(8);
    for (const [i, h] of hoyos.entries()) {
      expect(h.metro).toBeGreaterThan(2);
      expect(h.metro).toBeLessThan(LARGO_M - 1);
      expect(Math.sin(h.angulo)).toBeLessThan(0.6); // el agua está abajo (seno cerca de 1)
      if (i) expect(h.metro - hoyos[i - 1].metro).toBeGreaterThanOrEqual(2);
    }
  });
});
