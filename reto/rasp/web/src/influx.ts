// Acceso a InfluxDB desde el navegador, igual que Grafana: la página hace POST a ./api/v2/query
// (mismo origen) y el proxy (Caddy en Docker, Vite en desarrollo) agrega el token. La página nunca
// ve el token. Las respuestas llegan como CSV anotado y aquí se convierten en filas tipadas.

export type Cell = number | string | null;
export type Row = Record<string, Cell>;

export class InfluxError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface QueryOptions {
  org: string;
  signal?: AbortSignal;
}

/** Ejecuta una consulta Flux y devuelve las filas de todas las tablas del resultado. */
export async function query(flux: string, opts: QueryOptions): Promise<Row[]> {
  const res = await fetch(`./api/v2/query?org=${encodeURIComponent(opts.org)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/csv" },
    body: JSON.stringify({
      query: flux,
      type: "flux",
      dialect: {
        annotations: ["datatype", "group", "default"],
        header: true,
        delimiter: ",",
      },
    }),
    signal: opts.signal,
  });
  const text = await res.text();
  if (!res.ok) {
    let msg = text;
    try {
      msg = JSON.parse(text).message ?? text;
    } catch {
      /* no era JSON */
    }
    throw new InfluxError(res.status, msg || `HTTP ${res.status}`);
  }
  return parseAnnotatedCsv(text);
}

/** Texto seguro dentro de un string de Flux ("..."). */
export function fluxString(s: string): string {
  return `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\$\{/g, "\\${")}"`;
}

/** Instante en milisegundos como literal de tiempo de Flux (RFC3339). */
export function fluxTime(ms: number): string {
  return new Date(Math.floor(ms)).toISOString();
}

/** Separa el texto CSV en registros (respeta comillas, "" escapadas y saltos dentro de comillas). */
export function splitCsv(text: string): string[][] {
  const out: string[][] = [];
  let rec: string[] = [];
  let cell = "";
  let quoted = false;
  let i = 0;
  const n = text.length;
  while (i < n) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 2;
          continue;
        }
        quoted = false;
        i++;
        continue;
      }
      cell += ch;
      i++;
      continue;
    }
    if (ch === '"') {
      quoted = true;
      i++;
    } else if (ch === ",") {
      rec.push(cell);
      cell = "";
      i++;
    } else if (ch === "\r" || ch === "\n") {
      rec.push(cell);
      out.push(rec);
      rec = [];
      cell = "";
      i += ch === "\r" && text[i + 1] === "\n" ? 2 : 1;
    } else {
      cell += ch;
      i++;
    }
  }
  if (cell !== "" || rec.length > 0) {
    rec.push(cell);
    out.push(rec);
  }
  return out;
}

/** "2026-10-05T18:00:00.123456789Z" → milisegundos (con fracción). NaN si no es fecha. */
export function parseTime(s: string): number {
  const m = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(\.\d+)?(Z|[+-]\d\d:\d\d)$/.exec(s);
  if (!m) return NaN;
  const base = Date.parse(m[1] + m[3]);
  return m[2] ? base + Number(`0${m[2]}`) * 1000 : base;
}

function convert(raw: string, type: string): Cell {
  if (raw === "") return null;
  switch (type) {
    case "double":
    case "long":
    case "unsignedLong": {
      const v = Number(raw);
      return Number.isFinite(v) ? v : null;
    }
    case "boolean":
      return raw === "true" ? 1 : 0;
    case "dateTime:RFC3339":
    case "dateTime:RFC3339Nano": {
      const v = parseTime(raw);
      return Number.isFinite(v) ? v : null;
    }
    default:
      return raw;
  }
}

/**
 * CSV anotado de InfluxDB (https://docs.influxdata.com/influxdb/v2/reference/syntax/annotated-csv/).
 * Cada tabla trae #datatype, #group y #default, luego el encabezado y sus filas; si cambia el esquema,
 * llega otro bloque de anotaciones. Las columnas result y table se omiten. Un bloque con columna
 * "error" se convierte en excepción.
 */
export function parseAnnotatedCsv(text: string): Row[] {
  const rows: Row[] = [];
  let types: string[] = [];
  let defaults: string[] = [];
  let header: string[] | null = null;
  for (const rec of splitCsv(text)) {
    if (rec.length === 1 && rec[0] === "") {
      header = null; // línea en blanco: termina la tabla
      continue;
    }
    const first = rec[0];
    if (first === "#datatype") {
      types = rec;
      header = null;
      continue;
    }
    if (first === "#default") {
      defaults = rec;
      continue;
    }
    if (first.startsWith("#")) continue; // #group u otras anotaciones
    if (!header) {
      header = rec;
      continue;
    }
    if (header.includes("error") && header.includes("reference")) {
      const msg = rec[header.indexOf("error")] || "error en la consulta";
      throw new InfluxError(500, msg);
    }
    const row: Row = {};
    for (let c = 1; c < header.length; c++) {
      const name = header[c];
      if (name === "result" || name === "table" || name === "") continue;
      const raw = rec[c] === "" || rec[c] === undefined ? (defaults[c] ?? "") : rec[c];
      row[name] = convert(raw, types[c] ?? "string");
    }
    rows.push(row);
  }
  return rows;
}
