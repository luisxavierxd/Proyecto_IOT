// Cálculos que muestran los paneles (lecturas en un instante, umbrales, brújula, perfil de TDS,
// enlace, alertas, eventos). Puros: no dependen de React y se prueban en readings.test.ts.
import { fieldInfo, fmt, fmtAge } from "./fields";
import { leaksFrom, newestLeak, ORIGIN_LABEL, type Leak } from "./leaks";
import { hasField, indexAt, lastFinite, lastTimeAt, type MeasKey, type Session } from "./session";

export interface PanelCtx {
  session: Session;
  now: number; // instante mostrado (ms)
  seek: (t: number) => void;
  live: boolean; // siguiendo datos en vivo
  polling: boolean; // la corrida está en vivo (aunque se esté revisando hacia atrás)
  wallNow: number; // reloj del navegador (ms)
  /** Reloj del navegador cuando llegó el último dato nuevo de cada measurement (NaN = nunca). */
  seen: Record<MeasKey, number>;
  fields: { meas: MeasKey; fields: string[] }[];
  /** Fugas de la corrida con t <= now, de la más reciente a la más vieja. */
  leaks: Leak[];
  /** Fuga seleccionada (su instante en ms; NaN = ninguna). Se comparte entre Tubería, Fugas y Perfil. */
  leak: number;
  pickLeak: (t: number) => void;
  /** Versión pública (ductobot.dev por Cloudflare): sin acciones que escriban, como «Marcar fuga». */
  readOnly?: boolean;
  /** Demo (GitHub Pages o npm run demo): el video es el túnel simulado. */
  demo?: boolean;
}

// ─── umbrales (los mismos que el dashboard de Grafana) ───
export type Level = "ok" | "warn" | "crit";

/** TDS: verde < 600 ppm, ámbar 600–900, rojo > 900. */
export const TDS_WARN = 600;
export const TDS_CRIT = 900;
/** Temperatura del CPU de la Pi (°C). */
export const TEMP_WARN = 60;
export const TEMP_CRIT = 75;
/** Un dato más viejo que esto (en vivo) se considera atrasado. */
export const STALE_S = 3;

export function tdsLevel(ppm: number): Level | null {
  if (!Number.isFinite(ppm)) return null;
  return ppm > TDS_CRIT ? "crit" : ppm >= TDS_WARN ? "warn" : "ok";
}

export function tempLevel(c: number): Level | null {
  if (!Number.isFinite(c)) return null;
  return c >= TEMP_CRIT ? "crit" : c >= TEMP_WARN ? "warn" : "ok";
}

export function levelFor(key: string, v: number): Level | null {
  if (key === "telemetria:tds_ppm") return tdsLevel(v);
  if (key === "estado_pi:temp_cpu") return tempLevel(v);
  return null;
}

// ─── lecturas ───
export function split(key: string): [MeasKey, string] {
  const [m, f] = key.split(":");
  return [m as MeasKey, f];
}

export interface Reading {
  present: boolean; // el campo llegó alguna vez en la corrida
  value: number; // último valor con t <= instante mostrado (NaN si no hay)
}

export function read(ctx: Pick<PanelCtx, "session" | "now">, key: string): Reading {
  const [m, f] = split(key);
  const table = ctx.session.tables[m];
  if (!table || !hasField(table, f)) return { present: false, value: NaN };
  return { present: true, value: lastFinite(table, f, ctx.now) };
}

/** Segundos desde que llegó el último dato de la measurement (solo tiene sentido en vivo). */
export function ageS(ctx: Pick<PanelCtx, "seen" | "wallNow">, meas: MeasKey): number {
  const s = ctx.seen[meas];
  return Number.isFinite(s) ? Math.max(0, (ctx.wallNow - s) / 1000) : NaN;
}

// ─── brújula ───
const CARDINALS = ["N", "NE", "E", "SE", "S", "SO", "O", "NO"];

/** Rumbo en [0, 360). */
export function normDeg(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

/** Punto cardinal más cercano (0 = N, 90 = E), en español: N NE E SE S SO O NO. */
export function cardinal(deg: number): string {
  if (!Number.isFinite(deg)) return "–";
  return CARDINALS[Math.round(normDeg(deg) / 45) % 8];
}

// ─── perfil de TDS a lo largo de la tubería ───
export interface Profile {
  x: Float64Array; // centro de cada tramo (m)
  mean: Float64Array; // TDS promedio del tramo (ppm)
  max: Float64Array; // TDS máximo del tramo (ppm)
  bin: number; // largo del tramo (m)
}

const BINS = [0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 5, 10, 20, 50];

/** Largo de tramo «redondo» para que el perfil tenga ~300 puntos. */
export function autoBin(spanM: number): number {
  const target = spanM / 300;
  return BINS.find((b) => b >= target) ?? BINS[BINS.length - 1];
}

/**
 * Agrupa las muestras por distancia recorrida en tramos de `bin` metros (promedio y máximo de TDS).
 * Así el eje X queda ordenado aunque la boya se detenga o retroceda, y pasadas repetidas por el
 * mismo tramo se combinan.
 */
export function tdsProfile(dist: Float64Array, tds: Float64Array, bin?: number): Profile {
  let lo = Infinity,
    hi = -Infinity;
  for (let i = 0; i < dist.length; i++)
    if (Number.isFinite(dist[i]) && Number.isFinite(tds[i])) {
      lo = Math.min(lo, dist[i]);
      hi = Math.max(hi, dist[i]);
    }
  if (!Number.isFinite(lo)) return { x: new Float64Array(0), mean: new Float64Array(0), max: new Float64Array(0), bin: bin ?? 0.1 };
  const b = bin ?? autoBin(hi - lo);
  const first = Math.floor(lo / b);
  const n = Math.floor(hi / b) - first + 1;
  const sum = new Float64Array(n);
  const cnt = new Uint32Array(n);
  const max = new Float64Array(n).fill(-Infinity);
  for (let i = 0; i < dist.length; i++) {
    const d = dist[i],
      v = tds[i];
    if (!Number.isFinite(d) || !Number.isFinite(v)) continue;
    const k = Math.floor(d / b) - first;
    sum[k] += v;
    cnt[k]++;
    if (v > max[k]) max[k] = v;
  }
  const xs: number[] = [],
    means: number[] = [],
    maxs: number[] = [];
  for (let k = 0; k < n; k++)
    if (cnt[k]) {
      xs.push((first + k + 0.5) * b);
      means.push(sum[k] / cnt[k]);
      maxs.push(max[k]);
    }
  return { x: Float64Array.from(xs), mean: Float64Array.from(means), max: Float64Array.from(maxs), bin: b };
}

/** Primer instante en que la boya llegó a la distancia x (para saltar ahí desde el perfil). */
export function timeAtDistance(t: Float64Array, dist: Float64Array, x: number): number {
  let best = NaN,
    bestErr = Infinity;
  for (let i = 0; i < t.length; i++) {
    const d = dist[i];
    if (!Number.isFinite(d)) continue;
    if (d >= x) return t[i];
    if (x - d < bestErr) {
      bestErr = x - d;
      best = t[i];
    }
  }
  return best;
}

// ─── alertas ───
export interface Alert {
  id: string;
  level: Level;
  text: string;
  value: string;
}

export function activeAlerts(ctx: PanelCtx): Alert[] {
  const out: Alert[] = [];
  const tds = read(ctx, "telemetria:tds_ppm");
  const alarma = read(ctx, "telemetria:alarma");
  const boya = read(ctx, "telemetria:boya_ok");
  const temp = read(ctx, "estado_pi:temp_cpu");
  const lvTds = tdsLevel(tds.value);
  if (lvTds === "crit") out.push({ id: "tds", level: "crit", text: `TDS sobre ${TDS_CRIT} ppm`, value: `${fmt(tds.value, 0)} ppm` });
  else if (lvTds === "warn") out.push({ id: "tds", level: "warn", text: `TDS sobre ${TDS_WARN} ppm`, value: `${fmt(tds.value, 0)} ppm` });
  if (alarma.value >= 1) out.push({ id: "alarma", level: "crit", text: "Alarma de la boya activa", value: "" });
  if (boya.present && boya.value === 0) out.push({ id: "boya", level: "crit", text: "Boya sin señal", value: "" });
  // bits SIM_* de paquete_boya.h: la boya todavía inventa esos valores porque falta el sensor
  const sim = read(ctx, "telemetria:simulado");
  if (sim.present && sim.value > 0) {
    const cuales = [sim.value & 1 ? "movimiento" : "", sim.value & 2 ? "TDS" : ""].filter(Boolean).join(" y ");
    out.push({ id: "simulado", level: "warn", text: `Datos simulados en la boya: ${cuales}`, value: "" });
  }
  if (ctx.polling) {
    const telAge = ageS(ctx, "telemetria");
    const piAge = ageS(ctx, "estado_pi");
    if (Number.isFinite(telAge) && telAge > STALE_S)
      out.push({ id: "tel-stale", level: "crit", text: "Sin telemetría de la tablet", value: fmtAge(telAge) });
    else if (!Number.isFinite(telAge) && Number.isFinite(piAge))
      out.push({ id: "tel-none", level: "warn", text: "La Pi no recibe telemetría (¿S3 conectada?)", value: "" });
    if (Number.isFinite(piAge) && piAge > STALE_S)
      out.push({ id: "pi-stale", level: "warn", text: "Raspberry Pi sin reportar", value: fmtAge(piAge) });
  }
  const nuevo = newestLeak(leaksFrom(ctx.session.tables.fugas, ctx.now), ctx.now);
  // la fuga va primero: es lo que más importa del recorrido
  if (nuevo)
    out.unshift({
      id: "fuga",
      level: "crit",
      text: `Fuga nueva a ${fmt(nuevo.distancia, 1)} m (${ORIGIN_LABEL[nuevo.origen].toLowerCase()})`,
      value: fmtAge((ctx.now - nuevo.t) / 1000),
    });
  const lvTemp = tempLevel(temp.value);
  if (lvTemp === "crit" || lvTemp === "warn")
    out.push({ id: "temp", level: lvTemp, text: "Temperatura del CPU de la Pi", value: `${fmt(temp.value, 1)} °C` });
  const order: Record<Level, number> = { crit: 0, warn: 1, ok: 2 };
  return out.sort((a, b) => order[a.level] - order[b.level]);
}

// ─── eventos (botones de la tablet) ───
export interface EventRow {
  t: number;
  boton: string;
  activo: number;
}

/** Últimos `n` botones con t <= instante mostrado, del más reciente al más viejo. */
export function recentEvents(session: Session, now: number, n = 12): EventRow[] {
  const tb = session.tables.eventos;
  if (tb.t.length === 0 || now < tb.t[0]) return [];
  const botones = tb.tags.get("boton") ?? [];
  const activo = tb.num.get("activo");
  const out: EventRow[] = [];
  for (let i = indexAt(tb.t, now); i >= 0 && out.length < n; i--)
    out.push({ t: tb.t[i], boton: botones[i] || "?", activo: activo ? activo[i] : NaN });
  return out;
}

/** Instante del último dato de la measurement con t <= now. */
export function lastSampleAt(session: Session, meas: MeasKey, now: number): number {
  return lastTimeAt(session.tables[meas], now);
}

/** Etiqueta con unidad: «TDS (ppm)». */
export function labelWithUnit(key: string): string {
  const f = fieldInfo(key);
  return f.unit ? `${f.label} (${f.unit})` : f.label;
}
