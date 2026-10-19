// Fugas (measurement "fugas", un punto por fuga): lista, escala del diagrama de la tubería, franja
// de TDS por metro y acomodo de los marcadores. Puro: sin React; se prueba en leaks.test.ts.
import { indexAt, type Table } from "./session";

export type LeakOrigin = "camara" | "tds" | "manual";

export const ORIGIN_LABEL: Record<LeakOrigin, string> = {
  camara: "Cámara",
  tds: "TDS",
  manual: "Manual",
};

export interface Leak {
  /** Instante de la fuga (ms); también sirve de identificador (una fila por _time). */
  t: number;
  distancia: number; // m
  confianza: number; // 0..1 (NaN si no viene)
  tds: number; // ppm en ese punto (NaN si no viene)
  origen: LeakOrigin;
  foto: string; // archivo en /video/fotos/ ("" = sin foto)
}

/** Una fuga es «nueva» durante este tiempo (alerta y resaltado). */
export const NEW_LEAK_MS = 60_000;
/** Largo mínimo del diagrama de la tubería (m). */
export const MIN_PIPE_M = 10;

export function normOrigin(v: string | undefined): LeakOrigin {
  return v === "camara" || v === "tds" || v === "manual" ? v : "manual";
}

/** Fugas con t <= now (sin now: todas), de la más reciente a la más vieja. */
export function leaksFrom(table: Table, now = Infinity): Leak[] {
  if (table.t.length === 0 || now < table.t[0]) return [];
  const dist = table.num.get("distancia_m");
  const conf = table.num.get("confianza");
  const tds = table.num.get("tds_ppm");
  const origen = table.tags.get("origen") ?? [];
  const foto = table.tags.get("foto") ?? [];
  const last = Number.isFinite(now) ? indexAt(table.t, now) : table.t.length - 1;
  const out: Leak[] = [];
  for (let i = last; i >= 0; i--) {
    const d = dist ? dist[i] : NaN;
    if (!Number.isFinite(d)) continue; // sin distancia no se puede ubicar en la tubería
    out.push({
      t: table.t[i],
      distancia: d,
      confianza: conf ? conf[i] : NaN,
      tds: tds ? tds[i] : NaN,
      origen: normOrigin(origen[i]),
      foto: (foto[i] ?? "").trim(),
    });
  }
  return out;
}

/** La fuga más reciente si ocurrió hace menos de NEW_LEAK_MS respecto a now. */
export function newestLeak(leaks: Leak[], now: number, windowMs = NEW_LEAK_MS): Leak | null {
  const l = leaks[0];
  return l && now - l.t >= 0 && now - l.t <= windowMs ? l : null;
}

/** URL (relativa, por el proxy /video/) de la foto de una fuga; null si no tiene. */
export function photoUrl(foto: string): string | null {
  const f = foto.trim().replace(/^.*[\\/]/, ""); // solo el nombre del archivo
  return f ? `./video/fotos/${encodeURIComponent(f)}` : null;
}

// ─── diagrama de la tubería ───

/** Largo del diagrama: lo recorrido o la fuga más lejana, mínimo 10 m, redondeado al metro. */
export function pipeLength(maxDist: number, leaks: Leak[] = []): number {
  let m = Number.isFinite(maxDist) ? maxDist : 0;
  for (const l of leaks) m = Math.max(m, l.distancia);
  return Math.max(MIN_PIPE_M, Math.ceil(m));
}

export interface PipeScale {
  length: number; // m
  x0: number; // px del metro 0
  x1: number; // px del final
  /** Metros → px (fuera de rango se recorta a los extremos). */
  x: (m: number) => number;
  /** px → metros (para el cursor). */
  m: (px: number) => number;
}

export function pipeScale(length: number, x0: number, x1: number): PipeScale {
  const L = Math.max(1e-6, length);
  const w = Math.max(1, x1 - x0);
  return {
    length: L,
    x0,
    x1: x0 + w,
    x: (m) => x0 + (Math.min(L, Math.max(0, m)) / L) * w,
    m: (px) => (Math.min(w, Math.max(0, px - x0)) / w) * L,
  };
}

const STEPS = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500];

/** Marcas del eje: etiquetadas cada `major` m (≥ minPx entre etiquetas) y menores cada metro si caben. */
export function pipeTicks(s: PipeScale, minPx = 44): { major: number[]; minor: number[] } {
  const pxPerM = (s.x1 - s.x0) / s.length;
  const step = STEPS.find((k) => k * pxPerM >= minPx) ?? STEPS[STEPS.length - 1];
  const major: number[] = [];
  for (let m = 0; m <= s.length + 1e-9; m += step) major.push(m);
  if (major[major.length - 1] < s.length - 1e-9 && (s.length - major[major.length - 1]) * pxPerM >= minPx * 0.6)
    major.push(s.length);
  const minor: number[] = [];
  if (pxPerM >= 6 && step > 1)
    for (let m = 1; m < s.length; m++) if (m % step !== 0) minor.push(m);
  return { major, minor };
}

export interface HeatCell {
  m: number; // inicio del metro
  ppm: number; // TDS máximo medido en ese metro (NaN = sin datos)
}

/**
 * Franja de TDS por metro (máximo de cada metro, para no esconder picos), de 0 al largo del
 * diagrama. Solo cuenta las muestras con t <= now.
 */
export function heatStrip(t: Float64Array, dist: Float64Array, tds: Float64Array, length: number, now = Infinity): HeatCell[] {
  const n = Math.max(0, Math.ceil(length));
  const max = new Float64Array(n).fill(NaN);
  const last = Number.isFinite(now) ? (t.length && now >= t[0] ? indexAt(t, now) : -1) : t.length - 1;
  for (let i = 0; i <= last; i++) {
    const d = dist[i],
      v = tds[i];
    if (!Number.isFinite(d) || !Number.isFinite(v) || d < 0) continue;
    const k = Math.min(n - 1, Math.floor(d));
    if (!(max[k] >= v)) max[k] = v;
  }
  return Array.from(max, (ppm, m) => ({ m, ppm }));
}

/** Distancia máxima recorrida hasta now (NaN si no hay). */
export function maxDistance(t: Float64Array, dist: Float64Array, now = Infinity): number {
  const last = Number.isFinite(now) ? (t.length && now >= t[0] ? indexAt(t, now) : -1) : t.length - 1;
  let m = NaN;
  for (let i = 0; i <= last; i++) if (Number.isFinite(dist[i]) && !(m >= dist[i])) m = dist[i];
  return m;
}

export interface LeakMarker {
  leak: Leak;
  x: number; // px
  lane: number; // 0 = pegado a la tubería; 1, 2… = más arriba para no encimarse
}

/**
 * Posición de cada marcador. Los que quedarían a menos de `gapPx` de otro suben de carril (hasta
 * maxLanes; después se enciman en el último).
 */
export function layoutMarkers(leaks: Leak[], s: PipeScale, gapPx = 18, maxLanes = 3): LeakMarker[] {
  const sorted = [...leaks].sort((a, b) => a.distancia - b.distancia || a.t - b.t);
  const lastX: number[] = [];
  return sorted.map((leak) => {
    const x = s.x(leak.distancia);
    let lane = lastX.findIndex((px) => x - px >= gapPx);
    if (lane < 0) lane = lastX.length < maxLanes ? lastX.length : maxLanes - 1;
    lastX[lane] = x;
    return { leak, x, lane };
  });
}
