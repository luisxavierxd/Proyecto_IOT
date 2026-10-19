// Alimenta la sesión desde InfluxDB (de TelemetryStack, simplificado para Ductobot).
// - Siempre se carga la corrida completa: el perfil de TDS a lo largo de la tubería necesita todo el
//   recorrido, y una corrida a 2 Hz pesa poco (1 h ≈ 7 200 filas).
// - En vivo (la corrida tuvo datos hace menos de LIVE_RECENT_MS): polling cada 1 s, incremental desde
//   el último _time recibido con un solape de 5 s, y reintento con backoff si la consulta falla.
// - Revisión: carga una vez; con más de ~20 k puntos usa aggregateWindow.
import type { Row } from "./influx";
import type { FetchSpec, RunInfo } from "./queries";
import { emptySession, MEAS_KEYS, TableBuffer, type MeasKey, type Session } from "./session";

export const POLL_MS = 1000;
export const OVERLAP_MS = 5000;
export const STALE_MS = 3000; // sin datos nuevos por más de esto → «Sin datos hace N s»
export const MAX_BACKOFF_MS = 15000;
export const MAX_POINTS = 20000;
/** Una corrida cuyo último dato es más viejo que esto se abre en revisión, no en vivo. */
export const LIVE_RECENT_MS = 2 * 60 * 1000;
/** Frecuencia nominal de cada measurement (para decidir si hace falta agregar). */
const HZ: Record<MeasKey, number> = { telemetria: 2, estado_pi: 1, eventos: 0, fugas: 0 };

export type FeedState = "loading" | "live" | "stale" | "offline" | "review";

export interface FeedStatus {
  state: FeedState;
  /** true si sigue pidiendo datos nuevos (en vivo); false en revisión. */
  polling: boolean;
  /** ms del dato más reciente (telemetría o estado de la Pi). */
  lastData: number;
  /** Momento (reloj del navegador) del último intento exitoso. */
  lastOk: number;
  error?: string;
  /** Si la revisión se cargó con aggregateWindow, cada cuántos ms. */
  downsampledMs?: number;
  /**
   * Reloj del navegador cuando llegó el último dato nuevo de cada measurement (NaN = nunca). La edad
   * del dato se mide con esto y no con su _time, para no depender de que el reloj de la Pi esté bien.
   */
  seen: Record<MeasKey, number>;
}

const noneSeen = (): Record<MeasKey, number> => ({ telemetria: NaN, estado_pi: NaN, eventos: NaN, fugas: NaN });

export type Fetcher = (spec: FetchSpec) => Promise<Row[]>;

export interface FeedDeps {
  fetch: Fetcher;
  onUpdate: (session: Session, status: FeedStatus) => void;
  now?: () => number;
  setTimer?: (f: () => void, ms: number) => unknown;
  clearTimer?: (h: unknown) => void;
}

/** Ventana de aggregateWindow para no pasar de MAX_POINTS (0 = sin agregar). */
export function everyFor(meas: MeasKey, spanMs: number): number {
  const hz = HZ[meas];
  if (!hz) return 0;
  const every = Math.ceil(spanMs / MAX_POINTS);
  return every > 1000 / hz ? every : 0;
}

export class Feed {
  private buf: Record<MeasKey, TableBuffer> = {
    telemetria: new TableBuffer(),
    estado_pi: new TableBuffer(),
    eventos: new TableBuffer(),
    fugas: new TableBuffer(),
  };
  private gen = 0;
  private timer: unknown = null;
  private failures = 0;
  private run: RunInfo | null = null;
  private polling = false;
  private t0 = 0;
  private t1 = 0;
  private seen = noneSeen();
  private status: FeedStatus = { state: "loading", polling: false, lastData: NaN, lastOk: NaN, seen: noneSeen() };
  private deps: Required<FeedDeps>;

  constructor(deps: FeedDeps) {
    this.deps = {
      now: Date.now,
      setTimer: (f, ms) => setTimeout(f, ms),
      clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
      ...deps,
    };
  }

  /** Cambia de corrida: borra lo cargado y vuelve a empezar. */
  start(run: RunInfo) {
    this.stop();
    const gen = ++this.gen;
    this.run = run;
    for (const b of Object.values(this.buf)) b.clear();
    this.failures = 0;
    const now = this.deps.now();
    this.polling = now - run.last < LIVE_RECENT_MS;
    this.t0 = run.first - 1000;
    this.t1 = this.polling ? now : run.last;
    this.seen = noneSeen();
    this.status = { state: "loading", polling: this.polling, lastData: NaN, lastOk: NaN, seen: this.seen };
    this.emit();
    void this.load(gen);
  }

  stop() {
    this.gen++;
    if (this.timer !== null) this.deps.clearTimer(this.timer);
    this.timer = null;
  }

  private async load(gen: number) {
    const run = this.run!;
    const span = this.t1 - this.t0;
    let downsampled = 0;
    try {
      const specs = MEAS_KEYS.map((meas): FetchSpec => {
        const every = this.polling ? 0 : everyFor(meas, span);
        downsampled = Math.max(downsampled, every);
        return {
          meas,
          run: run.run,
          start: this.t0,
          ...(this.polling ? {} : { stop: this.t1 }),
          ...(every ? { every } : {}),
        };
      });
      const results = await Promise.all(specs.map((s) => this.deps.fetch(s)));
      if (gen !== this.gen) return;
      specs.forEach((s, k) => this.merge(s.meas, results[k]));
      this.ok(downsampled);
    } catch (e) {
      if (gen !== this.gen) return;
      this.fail(e);
    }
    // en vivo se sigue intentando; en revisión, solo si la primera carga falló
    if (this.polling || this.status.state === "offline") this.schedule(gen);
  }

  private schedule(gen: number) {
    const delay = this.failures === 0 ? POLL_MS : Math.min(MAX_BACKOFF_MS, POLL_MS * 2 ** this.failures);
    this.timer = this.deps.setTimer(() => void this.tick(gen), delay);
  }

  /** Una vuelta de polling: pide solo lo nuevo de cada measurement (con solape). */
  async tick(gen: number = this.gen) {
    if (gen !== this.gen || !this.run) return;
    if (!this.polling && this.buf.telemetria.length + this.buf.estado_pi.length === 0) {
      // revisión cuya carga falló: reintentar la carga completa
      return this.load(gen);
    }
    const run = this.run;
    try {
      const specs = MEAS_KEYS.map((meas): FetchSpec => {
        const last = this.buf[meas].last;
        const start = Number.isFinite(last) ? Math.max(this.t0, last - OVERLAP_MS) : this.t0;
        return { meas, run: run.run, start };
      });
      const results = await Promise.all(specs.map((s) => this.deps.fetch(s)));
      if (gen !== this.gen) return;
      specs.forEach((s, k) => this.merge(s.meas, results[k]));
      this.t1 = this.deps.now();
      this.ok(0);
    } catch (e) {
      if (gen !== this.gen) return;
      this.fail(e);
    }
    this.schedule(gen);
  }

  /** Agrega filas y anota cuándo llegó un dato nuevo (la primera vez, con el _time del dato). */
  private merge(meas: MeasKey, rows: Row[]) {
    const b = this.buf[meas];
    const prev = b.last;
    b.merge(rows);
    const last = b.last;
    if (Number.isFinite(last) && !(last <= prev)) {
      const now = this.deps.now();
      this.seen = { ...this.seen, [meas]: Number.isFinite(prev) ? now : Math.min(now, last) };
    }
  }

  private ok(downsampled: number) {
    this.failures = 0;
    const now = this.deps.now();
    const lastData = Math.max(this.buf.telemetria.last || -Infinity, this.buf.estado_pi.last || -Infinity);
    const lastSeen = Math.max(this.seen.telemetria || -Infinity, this.seen.estado_pi || -Infinity);
    const state: FeedState = !this.polling
      ? "review"
      : Number.isFinite(lastSeen) && now - lastSeen <= STALE_MS
        ? "live"
        : "stale";
    this.status = {
      state,
      polling: this.polling,
      lastData: Number.isFinite(lastData) ? lastData : NaN,
      lastOk: now,
      seen: this.seen,
      ...(downsampled ? { downsampledMs: downsampled } : {}),
    };
    this.emit();
  }

  private fail(e: unknown) {
    this.failures++;
    this.status = {
      ...this.status,
      state: "offline",
      error: e instanceof Error ? e.message : String(e),
    };
    this.emit();
  }

  snapshot(): Session {
    const s = emptySession();
    for (const k of MEAS_KEYS) s.tables[k] = this.buf[k].snapshot();
    s.t0 = this.t0;
    s.t1 = this.t1;
    return s;
  }

  private emit() {
    this.deps.onUpdate(this.snapshot(), this.status);
  }
}
