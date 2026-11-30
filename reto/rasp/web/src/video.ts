// Servicio de video de la Pi (GoPro, puerto 8090), visto a través del proxy /video/ (Caddy en Docker,
// Vite en desarrollo) para que la página solo hable con :8088:
//   GET  ./video/stream.mjpg   MJPEG (432×240, ~15 fps, limpio: las cajas las dibuja la página encima)
//   GET  ./video/detecciones   {"cuadro", "detecciones"}: las cajas del último cuadro (se pide cada ~150 ms)
//   GET  ./video/snapshot.jpg  último cuadro
//   GET  ./video/estado        JSON de abajo
//   GET  ./video/fotos/<f>.jpg fotos guardadas de fugas
//   POST ./video/captura       foto manual → {"foto": "<archivo>.jpg"}

export const VIDEO_BASE = "./video";
export const STREAM_URL = `${VIDEO_BASE}/stream.mjpg`;
export const SNAPSHOT_URL = `${VIDEO_BASE}/snapshot.jpg`;
export const ESTADO_POLL_MS = 1000;
export const DETECCIONES_POLL_MS = 150;
const TIMEOUT_MS = 2500;

export interface Detection {
  clase: string;
  score: number; // 0..1
  x: number; // caja normalizada 0..1
  y: number;
  w: number;
  h: number;
}

export interface VideoEstado {
  conectada: boolean;
  fps: number;
  ancho: number;
  alto: number;
  detector: string; // "sin modelo" | "coral" | "cpu" | "sin coral" | "filtro"
  detecciones: Detection[];
  fotos: number;
}

const num = (v: unknown, dflt = NaN) => (typeof v === "number" && Number.isFinite(v) ? v : dflt);
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Valida una lista de detecciones: cajas recortadas a 0..1, la más segura primero. */
export function parseDetecciones(raw: unknown): Detection[] {
  const dets = Array.isArray(raw) ? raw : [];
  return dets
    .filter((d): d is Record<string, unknown> => !!d && typeof d === "object")
    .map((d) => ({
      clase: typeof d.clase === "string" && d.clase ? d.clase : "?",
      score: clamp01(num(d.score, 0)),
      x: clamp01(num(d.x, 0)),
      y: clamp01(num(d.y, 0)),
      w: clamp01(num(d.w, 0)),
      h: clamp01(num(d.h, 0)),
    }))
    .sort((a, b) => b.score - a.score);
}

/** Valida el JSON de /estado; lo que falte o venga mal queda en un valor seguro. */
export function parseEstado(raw: unknown): VideoEstado {
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    conectada: r.conectada === true,
    fps: num(r.fps),
    ancho: num(r.ancho, 432),
    alto: num(r.alto, 240),
    detector: typeof r.detector === "string" && r.detector ? r.detector : "sin modelo",
    detecciones: parseDetecciones(r.detecciones),
    fotos: Math.max(0, Math.round(num(r.fotos, 0))),
  };
}

const DETECTOR_LABEL: Record<string, string> = {
  coral: "Coral",
  cpu: "CPU",
  "sin modelo": "Sin modelo",
  "sin coral": "Sin Coral",
  filtro: "Filtro",
};

export function detectorLabel(d: string): string {
  return DETECTOR_LABEL[d] ?? d;
}

async function withTimeout<T>(f: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const ac = new AbortController();
  const h = setTimeout(() => ac.abort(), TIMEOUT_MS);
  try {
    return await f(ac.signal);
  } finally {
    clearTimeout(h);
  }
}

/** Estado de la cámara. Lanza si el servicio no responde. */
export function fetchEstado(): Promise<VideoEstado> {
  return withTimeout(async (signal) => {
    const res = await fetch(`${VIDEO_BASE}/estado`, { cache: "no-store", signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return parseEstado(await res.json());
  });
}

/** Cajas del último cuadro (para dibujarlas encima del video). Lanza si el servicio no responde. */
export function fetchDetecciones(): Promise<Detection[]> {
  return withTimeout(async (signal) => {
    const res = await fetch(`${VIDEO_BASE}/detecciones`, { cache: "no-store", signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = (await res.json().catch(() => ({}))) as { detecciones?: unknown };
    return parseDetecciones(body.detecciones);
  });
}

/** Pide una foto manual ("Marcar fuga"). Devuelve el nombre del archivo guardado. */
export function capture(): Promise<string> {
  return withTimeout(async (signal) => {
    const res = await fetch(`${VIDEO_BASE}/captura`, { method: "POST", signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = (await res.json().catch(() => ({}))) as { foto?: unknown };
    return typeof body.foto === "string" ? body.foto : "";
  });
}
