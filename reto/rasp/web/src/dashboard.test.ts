import { describe, expect, it } from "vitest";
import {
  addPanel,
  defaultDashboards,
  normalize,
  PANEL_KINDS,
  parseFile,
  removePanel,
  toFile,
  updatePanel,
} from "./dashboard";
import { FIELDS } from "./fields";

describe("tableros", () => {
  it("los predeterminados son Inspección y Diagnóstico, y cada panel tiene posición", () => {
    const ds = defaultDashboards();
    expect(ds.map((d) => d.id)).toEqual(["inspeccion", "diagnostico"]);
    expect(ds.map((d) => d.name)).toEqual(["Inspección", "Diagnóstico"]);
    for (const d of ds) {
      expect(d.layout.map((g) => g.i).sort()).toEqual(d.panels.map((p) => p.id).sort());
      for (const g of d.layout) expect(g.x + g.w).toBeLessThanOrEqual(12);
    }
  });

  it("Inspección trae video, tubería, fugas, brújula, números, TDS, perfil, Pi, enlace, alertas y eventos", () => {
    const kinds = defaultDashboards()[0].panels.map((p) => p.kind);
    expect(kinds).toEqual(
      expect.arrayContaining([
        "video",
        "pipe",
        "leaks",
        "compass",
        "stat",
        "tds",
        "profile",
        "chart",
        "pi",
        "link",
        "alerts",
        "events",
      ]),
    );
  });

  it("Inspección empieza con el video y las fugas, con la tubería debajo a todo lo ancho", () => {
    const layout = defaultDashboards()[0].layout;
    const at = (id: string) => layout.find((g) => g.i === id)!;
    expect(at("video")).toMatchObject({ x: 0, y: 0 });
    expect(at("fugas").y).toBe(0);
    expect(at("tuberia")).toMatchObject({ x: 0, w: 12 });
    expect(at("tuberia").y).toBe(at("video").h);
  });

  it("el selector de paneles ofrece video, tubería y fugas", () => {
    expect(PANEL_KINDS.map((k) => k.kind)).toEqual(expect.arrayContaining(["video", "pipe", "leaks"]));
  });

  it("Diagnóstico grafica RSSI, pérdidas y temperatura del CPU", () => {
    const keys = defaultDashboards()[1].panels.flatMap((p) => p.keys ?? []);
    expect(keys).toEqual(
      expect.arrayContaining(["telemetria:rssi_dbm", "telemetria:perdidas_pct", "estado_pi:temp_cpu"]),
    );
  });

  it("todas las series de los predeterminados existen en el mapa de campos", () => {
    for (const d of defaultDashboards())
      for (const p of d.panels)
        for (const k of [...(p.keys ?? []), ...(p.key ? [p.key] : [])])
          expect(FIELDS[k], `${d.id}/${p.id}: ${k}`).toBeDefined();
  });

  it("exportar e importar conserva los tableros", () => {
    const ds = defaultDashboards();
    expect(parseFile(JSON.parse(JSON.stringify(toFile(ds))))).toEqual(ds);
  });

  it("descarta paneles desconocidos o repetidos y ubica los que no tienen posición", () => {
    const d = normalize({
      id: "x",
      panels: [
        { id: "a", kind: "chart", keys: ["telemetria:tds_ppm", 3] },
        { id: "a", kind: "compass" },
        { id: "b", kind: "map" },
        { id: "c", kind: "stat", key: "telemetria:velocidad_ms" },
      ],
      layout: [{ i: "a", x: 20, y: 0, w: 30, h: 5 }],
    })!;
    expect(d.panels.map((p) => p.id)).toEqual(["a", "c"]);
    expect(d.panels[0].keys).toEqual(["telemetria:tds_ppm"]);
    expect(d.layout[0]).toEqual({ i: "a", x: 11, y: 0, w: 12, h: 5 });
    expect(d.layout[1].y).toBe(5);
    expect(d.layout[1].h).toBe(PANEL_KINDS.find((k) => k.kind === "stat")!.h);
  });

  it("rechaza archivos inválidos", () => {
    expect(parseFile(null)).toBeNull();
    expect(parseFile({ dashboards: [] })).toBeNull();
    expect(parseFile({ dashboards: [{ id: "a", panels: [] }, { id: "a", panels: [] }] })).toBeNull();
  });

  it("agregar, editar y quitar paneles", () => {
    let d = defaultDashboards()[0];
    const n = d.panels.length;
    d = addPanel(d, "stat");
    const id = d.panels[n].id;
    expect(d.panels[n].key).toBe("telemetria:distancia_m");
    expect(d.layout.find((g) => g.i === id)!.y).toBeGreaterThanOrEqual(29);
    d = updatePanel(d, id, { key: "telemetria:tds_ppm" });
    expect(d.panels[n].key).toBe("telemetria:tds_ppm");
    d = removePanel(d, id);
    expect(d.panels.length).toBe(n);
    expect(d.layout.length).toBe(n);
  });
});
