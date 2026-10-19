import { describe, expect, it } from "vitest";
import { parseAnnotatedCsv, type Row } from "./influx";
import {
  heatStrip,
  layoutMarkers,
  leaksFrom,
  maxDistance,
  newestLeak,
  photoUrl,
  pipeLength,
  pipeScale,
  pipeTicks,
  type Leak,
} from "./leaks";
import { buildFlux } from "./queries";
import { TableBuffer } from "./session";

function table(rows: Row[]) {
  const t = new TableBuffer();
  t.merge(rows);
  return t.snapshot();
}

const leak = (over: Partial<Leak>): Leak => ({
  t: 0,
  distancia: 0,
  confianza: NaN,
  tds: NaN,
  origen: "camara",
  foto: "",
  ...over,
});

describe("consulta de fugas", () => {
  it("filtra measurement fugas y corrida, pivotea y nunca promedia", () => {
    const q = buildFlux("ductobot", { meas: "fugas", run: "r1", start: 0, stop: 1000, every: 5000 });
    expect(q).toContain('r._measurement == "fugas"');
    expect(q).toContain('r["corrida"] == "r1"');
    expect(q).toContain("pivot(");
    expect(q).not.toContain("aggregateWindow");
  });

  it("del CSV de InfluxDB a la lista de fugas (origen y foto como texto)", () => {
    const csv = [
      "#datatype,string,long,dateTime:RFC3339,string,double,double,string,double",
      "#group,false,false,false,false,false,false,false,false",
      "#default,_result,,,,,,,",
      ",result,table,_time,origen,confianza,distancia_m,foto,tds_ppm",
      ",,0,2026-10-18T18:00:01Z,camara,0.87,7.4,f_0001.jpg,640",
      ",,0,2026-10-18T18:00:05Z,tds,,9.25,,950",
      ",,0,2026-10-18T18:00:09Z,raro,0.5,3,,",
      ",,0,2026-10-18T18:00:12Z,manual,,,,", // sin distancia: no se puede ubicar
      "",
    ].join("\r\n");
    const tb = table(parseAnnotatedCsv(csv));
    const all = leaksFrom(tb);
    expect(all.map((l) => l.distancia)).toEqual([3, 9.25, 7.4]); // la más reciente primero
    expect(all[2]).toEqual({
      t: Date.UTC(2026, 9, 18, 18, 0, 1),
      distancia: 7.4,
      confianza: 0.87,
      tds: 640,
      origen: "camara",
      foto: "f_0001.jpg",
    });
    expect(all[1].origen).toBe("tds");
    expect(all[1].foto).toBe("");
    expect(Number.isNaN(all[1].confianza)).toBe(true);
    expect(all[0].origen).toBe("manual"); // origen desconocido → manual
  });

  it("solo las fugas hasta el instante mostrado", () => {
    const tb = table([
      { _time: 1000, distancia_m: 1, origen: "camara" },
      { _time: 2000, distancia_m: 2, origen: "tds" },
    ]);
    expect(leaksFrom(tb, 1500).map((l) => l.t)).toEqual([1000]);
    expect(leaksFrom(tb, 500)).toEqual([]);
    expect(leaksFrom(table([]))).toEqual([]);
  });

  it("fuga nueva: la última, si pasó hace 60 s o menos", () => {
    const ls = [leak({ t: 100_000 }), leak({ t: 10_000 })];
    expect(newestLeak(ls, 130_000)?.t).toBe(100_000);
    expect(newestLeak(ls, 160_001)).toBeNull();
    expect(newestLeak([], 0)).toBeNull();
  });

  it("URL de la foto por el proxy, sin rutas", () => {
    expect(photoUrl("f 1.jpg")).toBe("./video/fotos/f%201.jpg");
    expect(photoUrl("../../etc/x.jpg")).toBe("./video/fotos/x.jpg");
    expect(photoUrl("  ")).toBeNull();
  });
});

describe("diagrama de la tubería", () => {
  it("largo: lo recorrido o la fuga más lejana, mínimo 10 m", () => {
    expect(pipeLength(NaN)).toBe(10);
    expect(pipeLength(4.2)).toBe(10);
    expect(pipeLength(12.1)).toBe(13);
    expect(pipeLength(8, [leak({ distancia: 15.5 })])).toBe(16);
  });

  it("escala metros ↔ px y recorta fuera de rango", () => {
    const s = pipeScale(10, 20, 220);
    expect(s.x(0)).toBe(20);
    expect(s.x(5)).toBe(120);
    expect(s.x(10)).toBe(220);
    expect(s.x(-3)).toBe(20);
    expect(s.x(99)).toBe(220);
    expect(s.m(120)).toBe(5);
    expect(s.m(0)).toBe(0);
  });

  it("marcas cada metro si caben; si no, cada 2, 5, 10…", () => {
    expect(pipeTicks(pipeScale(10, 0, 1000)).major).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    const t = pipeTicks(pipeScale(50, 0, 500)); // 10 px por metro → cada 5 m
    expect(t.major).toEqual([0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50]);
    expect(t.minor).toContain(1);
    expect(t.minor).not.toContain(5);
  });

  it("franja de TDS: máximo por metro, solo hasta el instante mostrado", () => {
    const t = Float64Array.from([1, 2, 3, 4, 5]);
    const d = Float64Array.from([0.2, 0.8, 1.5, 2.1, 2.9]);
    const v = Float64Array.from([300, 650, 400, 1000, NaN]);
    const strip = heatStrip(t, d, v, 4);
    expect(strip.map((c) => c.ppm)).toEqual([650, 400, 1000, NaN]);
    expect(heatStrip(t, d, v, 4, 3).map((c) => c.ppm)).toEqual([650, 400, NaN, NaN]);
    expect(maxDistance(t, d)).toBe(2.9);
    expect(maxDistance(t, d, 2)).toBe(0.8);
  });

  it("marcadores: en su distancia, y los que se enciman suben de carril", () => {
    const s = pipeScale(10, 0, 100); // 10 px por metro
    const ms = layoutMarkers(
      [leak({ t: 1, distancia: 5 }), leak({ t: 2, distancia: 5.5 }), leak({ t: 3, distancia: 1 }), leak({ t: 4, distancia: 9 })],
      s,
      18,
    );
    expect(ms.map((m) => [m.leak.t, Math.round(m.x), m.lane])).toEqual([
      [3, 10, 0],
      [1, 50, 0],
      [2, 55, 1], // a 5 px de la anterior → carril 1
      [4, 90, 0],
    ]);
  });

  it("con más fugas encimadas que carriles, se quedan en el último", () => {
    const s = pipeScale(10, 0, 100);
    const ms = layoutMarkers([1, 2, 3, 4].map((t) => leak({ t, distancia: 5 })), s, 18, 3);
    expect(ms.map((m) => m.lane)).toEqual([0, 1, 2, 2]);
  });
});
