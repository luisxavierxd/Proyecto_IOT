import { describe, expect, it } from "vitest";
import { buildFlux, grafanaBase, grafanaLink, runsFromRows } from "./queries";

describe("consultas Flux", () => {
  it("filtra por measurement y corrida, y pivotea los campos", () => {
    const q = buildFlux("ductobot", { meas: "telemetria", run: "20261018-175603", start: Date.UTC(2026, 9, 18) });
    expect(q).toContain('from(bucket: "ductobot")');
    expect(q).toContain('range(start: 2026-10-18T00:00:00.000Z)');
    expect(q).toContain('r._measurement == "telemetria"');
    expect(q).toContain('r["corrida"] == "20261018-175603"');
    expect(q).toContain("pivot(");
    expect(q).not.toContain("aggregateWindow");
  });

  it("en revisión con muchos puntos promedia, salvo los eventos", () => {
    const spec = { run: "x", start: 0, stop: 1000, every: 1500 };
    expect(buildFlux("b", { ...spec, meas: "telemetria" })).toContain("aggregateWindow(every: 1500ms");
    expect(buildFlux("b", { ...spec, meas: "eventos" })).not.toContain("aggregateWindow");
    expect(buildFlux("b", { ...spec, meas: "estado_pi" })).toContain("stop: 1970-01-01T00:00:01.001Z");
  });
});

describe("lista de corridas", () => {
  it("une first/last, de la más reciente a la más vieja", () => {
    const runs = runsFromRows(
      [
        { corrida: "a", _time: 100 },
        { corrida: "b", _time: 500 },
        { corrida: "a", _time: 90 }, // estado_pi llegó antes que la telemetría
      ],
      [
        { corrida: "a", _time: 400 },
        { corrida: "b", _time: 900 },
        { corrida: "c", _time: 950 }, // solo last (raro, pero no debe romper)
        { _time: 999 }, // sin tag → se ignora
      ],
    );
    expect(runs).toEqual([
      { run: "c", first: 950, last: 950 },
      { run: "b", first: 500, last: 900 },
      { run: "a", first: 90, last: 400 },
    ]);
  });

  it("sin filas → sin corridas", () => {
    expect(runsFromRows([], [])).toEqual([]);
  });
});

describe("Grafana", () => {
  it("si config.json no trae URL, usa el puerto 3001 de la misma máquina", () => {
    expect(grafanaBase("", { protocol: "http:", hostname: "100.64.0.5" })).toBe("http://100.64.0.5:3001");
    expect(grafanaBase(" https://g.example/ ", { protocol: "http:", hostname: "x" })).toBe("https://g.example");
  });

  it("abre el dashboard ductobot-influx con el mismo rango", () => {
    expect(grafanaLink("http://pi:3001", 1000, 2000, false)).toBe(
      "http://pi:3001/d/ductobot-influx?orgId=1&from=1000&to=2000",
    );
    expect(grafanaLink("http://pi:3001/", 1000, 2000, true)).toBe(
      "http://pi:3001/d/ductobot-influx?orgId=1&from=1000&to=now",
    );
  });
});
