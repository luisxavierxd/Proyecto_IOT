// El simulador del modo demo tiene que contestar lo que la página entiende: se pasa su CSV por el
// mismo parser y las mismas consultas que usa App.tsx.
import { describe, expect, it } from "vitest";
import { parseAnnotatedCsv } from "../src/influx";
import { buildFlux, runsFlux, runsFromRows } from "../src/queries";
import { Corrida, csvAnotado, responder } from "./simulador";

const T0 = Date.parse("2026-10-29T12:00:00Z");

function consulta(flux: string, corridas: Corrida[], ahora: number) {
  return parseAnnotatedCsv(csvAnotado(responder(flux, corridas, ahora)));
}

describe("simulador del modo demo", () => {
  it("lista las corridas, la más reciente primero", () => {
    const vieja = new Corrida(T0 - 600_000, T0 - 360_000);
    const viva = new Corrida(T0 - 20_000);
    const ahora = T0;
    const runs = runsFromRows(
      consulta(runsFlux("ductobot", "first"), [vieja, viva], ahora),
      consulta(runsFlux("ductobot", "last"), [vieja, viva], ahora),
    );
    expect(runs.map((r) => r.run)).toEqual([viva.id, vieja.id]);
    expect(runs[1].first).toBe(vieja.inicio);
    expect(runs[1].last).toBeLessThanOrEqual(T0 - 360_000);
  });

  it("entrega telemetría a 2 Hz dentro del rango pedido", () => {
    const c = new Corrida(T0);
    const filas = consulta(buildFlux("ductobot", { meas: "telemetria", run: c.id, start: T0 + 10_000 }), [c], T0 + 20_000);
    expect(filas.length).toBe(21);
    expect(filas[0]._time).toBe(T0 + 10_000);
    expect(typeof filas[0].tds_ppm).toBe("number");
    expect(filas[0].distancia_m as number).toBeGreaterThan(2);
  });

  it("registra fugas por TDS y por cámara, con su foto", () => {
    const c = new Corrida(T0);
    const filas = consulta(buildFlux("ductobot", { meas: "fugas", run: c.id, start: T0 }), [c], T0 + 40_000);
    const origenes = filas.map((f) => f.origen);
    expect(origenes).toContain("camara");
    expect(origenes).toContain("tds");
    for (const f of filas) expect(f.foto).toMatch(/\.jpg$/);
    const tds = filas.find((f) => f.origen === "tds")!;
    expect(tds.distancia_m as number).toBeGreaterThan(6);
    expect(tds.distancia_m as number).toBeLessThan(9);
  });

  it("una fuga manual queda en la corrida", () => {
    const c = new Corrida(T0);
    c.avanzar(T0 + 5_000);
    c.fuga(T0 + 5_000, "manual", 1);
    const filas = consulta(buildFlux("ductobot", { meas: "fugas", run: c.id, start: T0 }), [c], T0 + 5_000);
    expect(filas.map((f) => f.origen)).toEqual(["manual"]);
  });

  it("no devuelve nada de otra corrida", () => {
    const c = new Corrida(T0);
    expect(consulta(buildFlux("ductobot", { meas: "telemetria", run: "otra", start: T0 }), [c], T0 + 5_000)).toEqual([]);
  });
});
