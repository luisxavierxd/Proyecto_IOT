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

describe("simulador en modo manual (túnel de la demo)", () => {
  const post = (d: import("./simulador").Demo, ruta: string, cuerpo: object, t: number) =>
    d.atender("POST", ruta, JSON.stringify(cuerpo), t);

  it("la corrida en vivo usa la telemetría que manda el túnel y borra la inventada", async () => {
    const { Demo } = await import("./simulador");
    const d = new Demo(T0, T0 - 60_000);
    const viva = d.corridas[1];
    viva.avanzar(T0);
    post(d, "/sim/estado", { dist: 1.5, vel: 0.3, rumbo: 90, tds: 400 }, T0 + 500);
    const tel = consulta(buildFlux("ductobot", { meas: "telemetria", run: viva.id, start: T0 - 120_000 }), d.corridas, T0 + 1000);
    expect(tel).toHaveLength(1);
    expect(tel[0].distancia_m).toBe(1.5);
    expect(tel[0].tds_ppm).toBe(400);
  });

  it("registra fugas de cámara con su metro y foto, y una por TDS al pasar de 900 ppm", async () => {
    const { Demo } = await import("./simulador");
    const d = new Demo(T0, T0);
    const viva = d.corridas[1];
    const jpg = btoa("JPEGFALSO");
    post(d, "/sim/estado", { dist: 2, vel: 0.3, rumbo: 90, tds: 350, cuadro: jpg }, T0 + 500);
    const r = post(d, "/sim/fuga", { origen: "camara", confianza: 0.82, distancia: 2.34, foto: jpg }, T0 + 600);
    const { foto } = JSON.parse(r.cuerpo as string);
    const img = d.atender("GET", `/video/fotos/${foto}`, "", T0 + 700);
    expect(img.tipo).toBe("image/jpeg");
    expect(new TextDecoder().decode(img.cuerpo as Uint8Array)).toBe("JPEGFALSO");
    post(d, "/sim/estado", { dist: 3, vel: 0.3, rumbo: 90, tds: 950 }, T0 + 1000);
    post(d, "/sim/estado", { dist: 3.1, vel: 0.3, rumbo: 90, tds: 980 }, T0 + 1500); // sigue en zona: no otra
    const fugas = consulta(buildFlux("ductobot", { meas: "fugas", run: viva.id, start: T0 - 60_000 }), d.corridas, T0 + 2000);
    expect(fugas.map((f) => [f.origen, f.distancia_m])).toEqual([["camara", 2.34], ["tds", 3]]);
  });
});

describe("sesiones del túnel", () => {
  it("una sesión nueva (otra visita o recarga) empieza una corrida nueva", async () => {
    const { Demo } = await import("./simulador");
    const d = new Demo(T0, T0);
    const post = (s: string, t: number) => d.atender("POST", "/sim/estado", JSON.stringify({ dist: 1, vel: 0.2, rumbo: 90, tds: 350, sesion: s }), t);
    const a = JSON.parse(post("a", T0 + 500).cuerpo as string).corrida;
    expect(JSON.parse(post("a", T0 + 1000).cuerpo as string).corrida).toBe(a);
    const b = JSON.parse(post("b", T0 + 5000).cuerpo as string).corrida;
    expect(b).not.toBe(a);
    expect(d.corridas.map((c) => c.id)).toContain(a);
  });
});
