import { describe, expect, it } from "vitest";
import type { Leak } from "./leaks";
import { leaksCsv, profileSvg, reportHtml, summarize, telemetryCsv } from "./report";
import { emptySession, type Table } from "./session";

function tel(cols: Record<string, number[]>, t: number[]): Table {
  return { t: Float64Array.from(t), num: new Map(Object.entries(cols).map(([k, v]) => [k, Float64Array.from(v)])), tags: new Map() };
}

const leak = (over: Partial<Leak>): Leak => ({ t: 0, distancia: 0, confianza: 1, tds: NaN, origen: "manual", foto: "", ...over });

describe("summarize", () => {
  it("resume distancia, TDS, pérdidas y simulados", () => {
    const s = emptySession();
    s.tables.telemetria = tel(
      { distancia_m: [0, 1, 2.5, 2], tds_ppm: [100, 300, 950, NaN], perdidas_pct: [0, 2, 4, NaN], simulado: [0, 0, 2, 0] },
      [1000, 2000, 3000, 4000],
    );
    const r = summarize("A", s, [leak({ t: 5, distancia: 2 }), leak({ t: 1, distancia: 1 })]);
    expect(r.distanceM).toBe(2.5);
    expect(r.tdsMean).toBeCloseTo(450);
    expect(r.tdsMax).toBe(950);
    expect(r.tdsMaxAtM).toBe(2.5);
    expect(r.lossesPct).toBeCloseTo(2);
    expect(r.simulatedPct).toBe(25);
    expect(r.leaks.map((l) => l.t)).toEqual([1, 5]); // de la primera a la última
    expect([r.t0, r.t1, r.samples]).toEqual([1000, 4000, 4]);
  });

  it("sin telemetría no truena", () => {
    const r = summarize("B", emptySession(), []);
    expect(r.samples).toBe(0);
    expect(Number.isNaN(r.distanceM)).toBe(true);
    expect(reportHtml(r, emptySession().tables.telemetria, "http://pi/", true)).toContain("No se registraron fugas");
  });
});

describe("CSV", () => {
  it("telemetría con hora ISO y celdas vacías para NaN", () => {
    const csv = telemetryCsv(tel({ distancia_m: [1.23456], tds_ppm: [NaN] }, [Date.UTC(2026, 10, 17, 15, 0, 0)]));
    expect(csv).toBe("hora_utc,distancia_m,tds_ppm\n2026-11-17T15:00:00.000Z,1.235,\n");
  });
  it("fugas numeradas en orden de tiempo", () => {
    const csv = leaksCsv([leak({ t: 2000, distancia: 3, foto: "b.jpg" }), leak({ t: 1000, distancia: 1, origen: "tds", tds: 900 })]);
    expect(csv.split("\n").slice(1, 3)).toEqual(["1,1970-01-01T00:00:01.000Z,1,tds,900,1,", "2,1970-01-01T00:00:02.000Z,3,manual,,1,b.jpg"]);
  });
});

describe("reportHtml", () => {
  it("escapa el nombre de la corrida y pone las fotos con URL absoluta", () => {
    const s = emptySession();
    s.tables.telemetria = tel({ distancia_m: [0, 5], tds_ppm: [200, 400] }, [0, 1000]);
    const r = summarize("<x>", s, [leak({ distancia: 3, foto: "f 1.jpg" })]);
    const html = reportHtml(r, s.tables.telemetria, "https://ductobot.dev/", true);
    expect(html).toContain("&lt;x&gt;");
    expect(html).not.toContain("<x>");
    expect(html).toContain('src="https://ductobot.dev/video/fotos/f%201.jpg"');
    expect(html).toContain("data:text/csv");
  });
  it("el perfil marca cada fuga", () => {
    const svg = profileSvg(tel({ distancia_m: [0, 1, 2], tds_ppm: [100, 200, 300] }, [0, 1, 2]), [leak({ distancia: 1 }), leak({ distancia: 2 })]);
    expect(svg.match(/class="leak"/g)).toHaveLength(2);
  });
});
