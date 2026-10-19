// Tableros configurables (del dashboard de Elyos): qué paneles hay, dónde van (cuadrícula de 12
// columnas) y qué muestran. Los predeterminados viven en src/layouts/*.json (versionados); los cambios
// del usuario se guardan en el navegador y se pueden exportar para subirlos al repo.
import diagnostico from "./layouts/diagnostico.json";
import inspeccion from "./layouts/inspeccion.json";

export const COLS = 12;
export const ROW_PX = 30;

export type PanelKind =
  | "compass"
  | "stat"
  | "tds"
  | "profile"
  | "chart"
  | "pi"
  | "link"
  | "alerts"
  | "events"
  | "video"
  | "pipe"
  | "leaks";

export const PANEL_KINDS: {
  kind: PanelKind;
  label: string;
  w: number;
  h: number;
}[] = [
  { kind: "video", label: "Video en vivo", w: 7, h: 12 },
  { kind: "pipe", label: "Tubería", w: 12, h: 7 },
  { kind: "leaks", label: "Fugas", w: 5, h: 12 },
  { kind: "compass", label: "Brújula", w: 3, h: 9 },
  { kind: "stat", label: "Número", w: 3, h: 4 },
  { kind: "tds", label: "TDS", w: 3, h: 5 },
  { kind: "profile", label: "Perfil de TDS", w: 9, h: 10 },
  { kind: "chart", label: "Gráfica", w: 6, h: 7 },
  { kind: "pi", label: "Raspberry Pi", w: 4, h: 7 },
  { kind: "link", label: "Enlace", w: 4, h: 6 },
  { kind: "alerts", label: "Alertas", w: 4, h: 6 },
  { kind: "events", label: "Eventos", w: 4, h: 6 },
];

export interface PanelSpec {
  id: string;
  kind: PanelKind;
  title?: string;
  keys?: string[]; // chart: "measurement:campo"
  key?: string; // stat: "measurement:campo"
}

export interface GridItem {
  i: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Dashboard {
  id: string;
  name: string;
  panels: PanelSpec[];
  layout: GridItem[];
}

export interface DashboardFile {
  version: 1;
  dashboards: Dashboard[];
}

/** v2: Inspección empieza con video, fugas y tubería (cambiar la clave hace que todos vean el nuevo predeterminado). */
export const STORAGE_KEY = "ductobot-dashboards-v2";

export function defaultDashboards(): Dashboard[] {
  return [inspeccion, diagnostico].map((d) => normalize(d)).filter((d): d is Dashboard => !!d);
}

const KINDS = new Set(PANEL_KINDS.map((k) => k.kind));
const isNum = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v);
const isStr = (v: unknown): v is string =>
  typeof v === "string" && v.length > 0;

/** Valida y completa un tablero (de JSON importado o guardado). null si no sirve. */
export function normalize(raw: unknown): Dashboard | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (!isStr(r.id) || !Array.isArray(r.panels)) return null;
  const panels: PanelSpec[] = [];
  const seen = new Set<string>();
  for (const p of r.panels as Record<string, unknown>[]) {
    if (!p || !isStr(p.id) || !KINDS.has(p.kind as PanelKind) || seen.has(p.id))
      continue;
    seen.add(p.id);
    panels.push({
      id: p.id,
      kind: p.kind as PanelKind,
      ...(isStr(p.title) ? { title: p.title } : {}),
      ...(Array.isArray(p.keys) ? { keys: p.keys.filter(isStr) } : {}),
      ...(isStr(p.key) ? { key: p.key } : {}),
    });
  }
  const given = new Map<string, GridItem>();
  if (Array.isArray(r.layout))
    for (const g of r.layout as Record<string, unknown>[]) {
      if (g && isStr(g.i) && seen.has(g.i) && [g.x, g.y, g.w, g.h].every(isNum))
        given.set(g.i, {
          i: g.i,
          x: clamp(g.x as number, 0, COLS - 1),
          y: Math.max(0, g.y as number),
          w: clamp(g.w as number, 1, COLS),
          h: Math.max(1, g.h as number),
        });
    }
  // paneles sin posición: al final, uno debajo del otro
  let bottom = Math.max(0, ...[...given.values()].map((g) => g.y + g.h));
  const layout = panels.map((p) => {
    const g = given.get(p.id);
    if (g) return g;
    const size = PANEL_KINDS.find((k) => k.kind === p.kind)!;
    const item = { i: p.id, x: 0, y: bottom, w: size.w, h: size.h };
    bottom += size.h;
    return item;
  });
  return {
    id: r.id,
    name: isStr(r.name) ? r.name : r.id,
    panels,
    layout,
  };
}

/** Lee un archivo de tableros (exportado o guardado). null si no es válido. */
export function parseFile(raw: unknown): Dashboard[] | null {
  if (!raw || typeof raw !== "object") return null;
  const list = (raw as { dashboards?: unknown }).dashboards;
  if (!Array.isArray(list)) return null;
  const out = list.map(normalize).filter((d): d is Dashboard => !!d);
  const ids = new Set(out.map((d) => d.id));
  return out.length > 0 && ids.size === out.length ? out : null;
}

export function toFile(dashboards: Dashboard[]): DashboardFile {
  return { version: 1, dashboards };
}

export function loadStored(): Dashboard[] {
  try {
    localStorage.removeItem("ductobot-dashboards-v1"); // tableros de la versión anterior
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return parseFile(JSON.parse(raw)) ?? defaultDashboards();
  } catch {
    /* sin almacenamiento o JSON dañado: predeterminados */
  }
  return defaultDashboards();
}

export function store(dashboards: Dashboard[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(toFile(dashboards)));
  } catch {
    /* sin almacenamiento: los cambios duran hasta recargar */
  }
}

export function newId(prefix: string, taken: Iterable<string>): string {
  const set = new Set(taken);
  for (let n = 1; ; n++) if (!set.has(`${prefix}${n}`)) return `${prefix}${n}`;
}

/** Agrega un panel debajo de todo lo demás. */
export function addPanel(d: Dashboard, kind: PanelKind): Dashboard {
  const id = newId(
    kind,
    d.panels.map((p) => p.id),
  );
  const size = PANEL_KINDS.find((k) => k.kind === kind)!;
  const bottom = Math.max(0, ...d.layout.map((g) => g.y + g.h));
  const spec: PanelSpec = { id, kind };
  if (kind === "chart") spec.keys = [];
  if (kind === "stat") spec.key = "telemetria:distancia_m";
  return {
    ...d,
    panels: [...d.panels, spec],
    layout: [...d.layout, { i: id, x: 0, y: bottom, w: size.w, h: size.h }],
  };
}

export function removePanel(d: Dashboard, id: string): Dashboard {
  return {
    ...d,
    panels: d.panels.filter((p) => p.id !== id),
    layout: d.layout.filter((g) => g.i !== id),
  };
}

export function updatePanel(
  d: Dashboard,
  id: string,
  patch: Partial<PanelSpec>,
): Dashboard {
  return {
    ...d,
    panels: d.panels.map((p) => (p.id === id ? { ...p, ...patch } : p)),
  };
}

function clamp(v: number, lo: number, hi: number) {
  return Math.min(hi, Math.max(lo, v));
}
