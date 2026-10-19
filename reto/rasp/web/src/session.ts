// Datos en memoria (de TelemetryStack): por measurement (telemetria, estado_pi, eventos, fugas), tiempos
// ordenados (ms epoch) y columnas numéricas alineadas. TableBuffer recibe filas de InfluxDB
// (consultas incrementales con solape) sin duplicar ni dejar huecos, y entrega instantáneas.
import type { Row } from "./influx";

/** Measurements que escribe reto/rasp/receptor/receptor.py. */
export type MeasKey = "telemetria" | "estado_pi" | "eventos" | "fugas";
export const MEAS_KEYS: MeasKey[] = ["telemetria", "estado_pi", "eventos", "fugas"];

export const MEAS_LABEL: Record<MeasKey, string> = {
  telemetria: "Telemetría de la boya",
  estado_pi: "Raspberry Pi",
  eventos: "Botones de la tablet",
  fugas: "Fugas",
};

/**
 * Columnas de texto que se conservan; el resto de strings se ignora. boton (eventos), origen
 * (tag de fugas: camara | tds | manual) y foto (campo string de fugas: archivo en /video/fotos/).
 */
const TAG_COLUMNS = new Set(["boton", "origen", "foto"]);

export interface Table {
  t: Float64Array;
  num: Map<string, Float64Array>;
  tags: Map<string, string[]>;
}

export const EMPTY_TABLE: Table = {
  t: new Float64Array(0),
  num: new Map(),
  tags: new Map(),
};

export interface Session {
  tables: Record<MeasKey, Table>;
  /** Rango cargado (ms): de la primera muestra de la corrida a ahora (en vivo) o a la última. */
  t0: number;
  t1: number;
}

export function emptySession(): Session {
  return {
    tables: { telemetria: EMPTY_TABLE, estado_pi: EMPTY_TABLE, eventos: EMPTY_TABLE, fugas: EMPTY_TABLE },
    t0: 0,
    t1: 0,
  };
}

/** Índice de la última muestra con t <= x (0 si x es anterior a todo). */
export function indexAt(t: Float64Array, x: number): number {
  let lo = 0,
    hi = t.length - 1;
  if (hi < 0 || x < t[0]) return 0;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (t[mid] <= x) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** El campo existe en la tabla con al menos un valor. */
export function hasField(table: Table, field: string): boolean {
  const a = table.num.get(field);
  if (!a) return false;
  for (let i = 0; i < a.length; i++) if (Number.isFinite(a[i])) return true;
  return false;
}

/** Último valor finito del campo con t <= x (salta huecos del pivot). NaN si no hay. */
export function lastFinite(table: Table, field: string, x: number): number {
  const a = table.num.get(field);
  if (!a || a.length === 0 || x < table.t[0]) return NaN;
  for (let i = indexAt(table.t, x); i >= 0; i--) if (Number.isFinite(a[i])) return a[i];
  return NaN;
}

/** Instante de la última muestra con t <= x. NaN si no hay. */
export function lastTimeAt(table: Table, x: number): number {
  if (table.t.length === 0 || x < table.t[0]) return NaN;
  return table.t[indexAt(table.t, x)];
}

export function lastTime(table: Table): number {
  return table.t.length ? table.t[table.t.length - 1] : NaN;
}

/** Acumula filas ordenadas por _time. Una fila con el mismo _time reemplaza a la anterior. */
export class TableBuffer {
  private t: number[] = [];
  private num = new Map<string, number[]>();
  private tags = new Map<string, string[]>();
  private dirty = true;
  private snap: Table = EMPTY_TABLE;

  get length() {
    return this.t.length;
  }

  get last(): number {
    return this.t.length ? this.t[this.t.length - 1] : NaN;
  }

  clear() {
    this.t = [];
    this.num.clear();
    this.tags.clear();
    this.dirty = true;
  }

  /** Inserta o reemplaza filas. Devuelve cuántas filas nuevas (no repetidas) entraron. */
  merge(rows: Row[]): number {
    let added = 0;
    for (const row of rows) {
      const time = row._time;
      if (typeof time !== "number" || !Number.isFinite(time)) continue;
      let i = this.t.length;
      let replace = false;
      if (i > 0 && time <= this.t[i - 1]) {
        // fuera de orden o solape: búsqueda binaria del primer t >= time
        let lo = 0,
          hi = this.t.length;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (this.t[mid] < time) lo = mid + 1;
          else hi = mid;
        }
        i = lo;
        replace = this.t[i] === time;
      }
      if (!replace) {
        this.t.splice(i, 0, time);
        for (const col of this.num.values()) col.splice(i, 0, NaN);
        for (const col of this.tags.values()) col.splice(i, 0, "");
        added++;
      }
      for (const [k, v] of Object.entries(row)) {
        if (k === "_time") continue;
        if (typeof v === "number") {
          let col = this.num.get(k);
          if (!col) {
            col = new Array(this.t.length).fill(NaN);
            this.num.set(k, col);
          }
          col[i] = v;
        } else if (TAG_COLUMNS.has(k)) {
          let col = this.tags.get(k);
          if (!col) {
            col = new Array(this.t.length).fill("");
            this.tags.set(k, col);
          }
          col[i] = v ?? "";
        } else if (v === null) {
          const col = this.num.get(k);
          if (col && replace) col[i] = NaN;
        }
      }
      this.dirty = true;
    }
    return added;
  }

  snapshot(): Table {
    if (!this.dirty) return this.snap;
    const num = new Map<string, Float64Array>();
    for (const [k, v] of this.num) num.set(k, Float64Array.from(v));
    const tags = new Map<string, string[]>();
    for (const [k, v] of this.tags) tags.set(k, v.slice());
    this.snap = { t: Float64Array.from(this.t), num, tags };
    this.dirty = false;
    return this.snap;
  }
}

/** Campos numéricos graficables de cada measurement (los que tienen datos). Las fugas son eventos
 * sueltos y tienen sus propios paneles (Tubería y Fugas), así que no salen en la gráfica libre. */
export function numericFields(session: Session): { meas: MeasKey; fields: string[] }[] {
  const HIDDEN = new Set(["seq", "activo"]);
  return MEAS_KEYS.filter((meas) => meas !== "fugas").map((meas) => ({
    meas,
    fields: [...session.tables[meas].num.keys()]
      .filter((f) => !HIDDEN.has(f) && hasField(session.tables[meas], f))
      .sort(),
  })).filter((g) => g.fields.length > 0);
}
