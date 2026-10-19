import { describe, expect, it } from "vitest";
import type { Row } from "./influx";
import {
  activeAlerts,
  autoBin,
  cardinal,
  normDeg,
  read,
  recentEvents,
  tdsLevel,
  tdsProfile,
  tempLevel,
  timeAtDistance,
  type PanelCtx,
} from "./readings";
import { emptySession, TableBuffer, type Session } from "./session";

function table(rows: Row[]) {
  const t = new TableBuffer();
  t.merge(rows);
  return t.snapshot();
}

function session(tel: Row[], pi: Row[] = [], ev: Row[] = [], fugas: Row[] = []): Session {
  const s = emptySession();
  s.tables.telemetria = table(tel);
  s.tables.estado_pi = table(pi);
  s.tables.eventos = table(ev);
  s.tables.fugas = table(fugas);
  return s;
}

function ctx(s: Session, over: Partial<PanelCtx> = {}): PanelCtx {
  return {
    session: s,
    now: 10_000,
    seek: () => {},
    live: false,
    polling: false,
    wallNow: 10_000,
    seen: { telemetria: NaN, estado_pi: NaN, eventos: NaN, fugas: NaN },
    fields: [],
    leaks: [],
    leak: NaN,
    pickLeak: () => {},
    ...over,
  };
}

describe("umbrales", () => {
  it("TDS: verde < 600, ámbar 600–900, rojo > 900", () => {
    expect(tdsLevel(250)).toBe("ok");
    expect(tdsLevel(599)).toBe("ok");
    expect(tdsLevel(600)).toBe("warn");
    expect(tdsLevel(900)).toBe("warn");
    expect(tdsLevel(901)).toBe("crit");
    expect(tdsLevel(NaN)).toBeNull();
  });
  it("temperatura del CPU como en Grafana (60 / 75 °C)", () => {
    expect(tempLevel(52)).toBe("ok");
    expect(tempLevel(61)).toBe("warn");
    expect(tempLevel(80)).toBe("crit");
  });
});

describe("brújula", () => {
  it("puntos cardinales en español", () => {
    expect(cardinal(0)).toBe("N");
    expect(cardinal(44)).toBe("NE");
    expect(cardinal(90)).toBe("E");
    expect(cardinal(135)).toBe("SE");
    expect(cardinal(180)).toBe("S");
    expect(cardinal(245)).toBe("SO");
    expect(cardinal(270)).toBe("O");
    expect(cardinal(315)).toBe("NO");
    expect(cardinal(359)).toBe("N");
    expect(cardinal(-90)).toBe("O");
    expect(cardinal(NaN)).toBe("–");
  });
  it("normaliza a [0, 360)", () => {
    expect(normDeg(370)).toBe(10);
    expect(normDeg(-10)).toBe(350);
  });
});

describe("perfil de TDS", () => {
  it("agrupa por tramos de distancia, con promedio y máximo", () => {
    const dist = Float64Array.from([0.02, 0.07, 0.12, 0.31, NaN, 0.33]);
    const tds = Float64Array.from([200, 300, 400, 1000, 999, NaN]);
    const p = tdsProfile(dist, tds, 0.1);
    expect(p.bin).toBe(0.1);
    expect([...p.x].map((x) => +x.toFixed(2))).toEqual([0.05, 0.15, 0.35]);
    expect([...p.mean]).toEqual([250, 400, 1000]);
    expect([...p.max]).toEqual([300, 400, 1000]);
  });
  it("el eje X queda ordenado aunque el robot retroceda", () => {
    const dist = Float64Array.from([0, 1, 2, 1.5, 3]);
    const tds = Float64Array.from([1, 2, 3, 4, 5]);
    const p = tdsProfile(dist, tds, 1);
    for (let i = 1; i < p.x.length; i++) expect(p.x[i]).toBeGreaterThan(p.x[i - 1]);
    expect([...p.mean]).toEqual([1, 3, 3, 5]); // tramo 1–2 m: (2 + 4) / 2
  });
  it("sin datos → perfil vacío", () => {
    expect(tdsProfile(new Float64Array(0), new Float64Array(0)).x.length).toBe(0);
  });
  it("tramo automático de ~300 puntos", () => {
    expect(autoBin(10)).toBe(0.05);
    expect(autoBin(60)).toBe(0.2);
    expect(autoBin(1000)).toBe(5);
  });
  it("instante en que se llegó a una distancia", () => {
    const t = Float64Array.from([10, 20, 30]);
    const d = Float64Array.from([0, 1, 2]);
    expect(timeAtDistance(t, d, 0.5)).toBe(20);
    expect(timeAtDistance(t, d, 5)).toBe(30); // más allá: la más cercana
  });
});

describe("lecturas y alertas", () => {
  const tel: Row[] = [
    { _time: 9_000, tds_ppm: 300, boya_ok: 1, alarma: 0, distancia_m: 1 },
    { _time: 9_500, tds_ppm: 950, boya_ok: 0, alarma: 1, distancia_m: 1.2 },
  ];
  it("lee el último valor <= instante mostrado", () => {
    const s = session(tel);
    expect(read(ctx(s, { now: 9_200 }), "telemetria:tds_ppm").value).toBe(300);
    expect(read(ctx(s), "telemetria:tds_ppm").value).toBe(950);
    expect(read(ctx(s), "estado_pi:temp_cpu")).toEqual({ present: false, value: NaN });
  });
  it("TDS alto, alarma y boya sin señal", () => {
    const ids = activeAlerts(ctx(session(tel))).map((a) => a.id);
    expect(ids).toEqual(expect.arrayContaining(["tds", "alarma", "boya"]));
  });
  it("en vivo: telemetría y Pi atrasadas (por reloj de llegada)", () => {
    const s = session(tel.slice(0, 1), [{ _time: 9_000, temp_cpu: 50 }]);
    const c = ctx(s, { polling: true, wallNow: 20_000, seen: { telemetria: 15_000, estado_pi: 19_000, eventos: NaN } });
    const ids = activeAlerts(c).map((a) => a.id);
    expect(ids).toContain("tel-stale");
    expect(ids).not.toContain("pi-stale");
    const c2 = { ...c, seen: { telemetria: 19_500, estado_pi: 10_000, eventos: NaN } };
    expect(activeAlerts(c2).map((a) => a.id)).toEqual(["pi-stale"]);
  });
  it("fuga nueva (últimos 60 s) va primero; una vieja ya no alerta", () => {
    const s = session(tel, [], [], [{ _time: 8_000, distancia_m: 7.4, origen: "camara" }]);
    const a = activeAlerts(ctx(s));
    expect(a[0].id).toBe("fuga");
    expect(a[0].text).toContain("7.4 m");
    expect(activeAlerts(ctx(s, { now: 80_000 })).map((x) => x.id)).not.toContain("fuga");
  });
  it("sin datos no hay alertas ni errores", () => {
    expect(activeAlerts(ctx(emptySession()))).toEqual([]);
    expect(activeAlerts(ctx(emptySession(), { polling: true }))).toEqual([]);
  });
});

describe("eventos", () => {
  it("últimos botones, del más reciente al más viejo, hasta el instante mostrado", () => {
    const s = session(
      [],
      [],
      [
        { _time: 1_000, boton: "captura", activo: 1 },
        { _time: 2_000, boton: "luces", activo: 0 },
        { _time: 30_000, boton: "futuro", activo: 1 },
      ],
    );
    expect(recentEvents(s, 10_000)).toEqual([
      { t: 2_000, boton: "luces", activo: 0 },
      { t: 1_000, boton: "captura", activo: 1 },
    ]);
    expect(recentEvents(emptySession(), 10_000)).toEqual([]);
  });
});
