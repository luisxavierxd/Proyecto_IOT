// Modo demo (npm run demo): la página corre en una laptop sin la Pi. Este plugin de Vite hace de
// InfluxDB y del servicio de video con datos inventados, para probar la interfaz sin hardware:
//   POST /api/v2/query      responde las mismas consultas Flux que manda la página (queries.ts)
//   GET  /video/estado      cámara conectada, detector "demo" y una detección cerca de cada fuga
//   GET  /video/detecciones solo las cajas (la página las dibuja encima del video)
//   GET  /video/stream.mjpg un SVG animado en lugar del MJPEG de la GoPro
//   GET  /video/snapshot.jpg, /video/fotos/<f>   SVG con el nombre de la foto
//   POST /video/captura     «Marcar fuga»: registra una fuga manual en la corrida en vivo
//   GET  /config.json       org y bucket "ductobot"
// Hay dos corridas: una vieja de 4 min (modo Revisión) y una en vivo que arranca con el servidor y
// avanza a 2 Hz igual que la boya simulada del ESP32 (~0.3 m/s, agua sucia entre 6 y 9 m de cada 15 m).
// Las reglas de fugas son las de receptor.py (TDS > 900 ppm, se rearma < 850 ppm).
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";

const TEL_MS = 500; // telemetría a 2 Hz
const PI_MS = 1000; // estado de la Pi cada 1 s
const VEL = 0.3; // m/s
const TDS_FUGA = 900;
const TDS_SALIDA = 850;
/** Metros (de cada vuelta de 15 m) donde «la cámara» ve una fuga. */
const FUGAS_CAMARA = [3.2, 11.5];
/** Cada cuánto alguien presiona el botón Detección (ON/OFF) de la tablet. */
const DETECCION_MS = 45_000;

type Valor = number | string | null;
type Fila = Record<string, Valor> & { _time: number };
type Meas = "telemetria" | "estado_pi" | "eventos" | "fugas";

/** Pseudoaleatorio con semilla: la misma corrida da los mismos datos. */
function azar(semilla: number) {
  let s = semilla >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

const r1 = (v: number) => Math.round(v * 10) / 10;
const r2 = (v: number) => Math.round(v * 100) / 100;

function idCorrida(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/** Una corrida: genera filas a medida que pasa el tiempo (hasta `fin` si es vieja). */
export class Corrida {
  readonly id: string;
  readonly inicio: number;
  private fin: number;
  private rnd: () => number;
  private tablas: Record<Meas, Fila[]> = { telemetria: [], estado_pi: [], eventos: [], fugas: [] };
  private tTel: number;
  private tPi: number;
  private seq = 0;
  private dist = 0;
  private rumbo = 90;
  private tds = 350;
  private enZona = false;
  private camaraVista = new Set<string>();
  private deteccion = 1;
  private tDeteccion: number;
  private fotos = 0;
  /** Modo manual: la telemetría la manda el túnel simulado de la página (/sim/estado), no se inventa. */
  private manual = false;
  private detExterna = 0;

  constructor(inicio: number, fin = Infinity) {
    this.inicio = inicio;
    this.fin = fin;
    this.id = idCorrida(inicio);
    this.rnd = azar(inicio % 2 ** 31);
    this.tTel = inicio;
    this.tPi = inicio;
    this.tDeteccion = inicio + DETECCION_MS / 3;
  }

  /** Genera todo lo que falte hasta `ahora`. */
  avanzar(ahora: number) {
    const hasta = Math.min(ahora, this.fin);
    if (this.manual) {
      while (this.tPi <= hasta) {
        this.estadoPi(this.tPi);
        this.tPi += PI_MS;
      }
      return;
    }
    while (this.tTel <= hasta || this.tPi <= hasta) {
      if (this.tTel <= this.tPi) {
        this.telemetria(this.tTel);
        this.tTel += TEL_MS;
      } else {
        this.estadoPi(this.tPi);
        this.tPi += PI_MS;
      }
    }
  }

  private telemetria(t: number) {
    const rnd = this.rnd;
    const vel = Math.max(0, VEL + (rnd() - 0.5) * 0.08);
    const antes = this.dist;
    this.dist += (vel * TEL_MS) / 1000;
    // la tubería da curvas suaves: el rumbo oscila ±40° alrededor del este
    this.rumbo = (90 + 40 * Math.sin(this.dist / 5) + (rnd() - 0.5) * 4 + 360) % 360;
    // TDS: limpio ~350 ppm; entre 6 y 9 m de cada vuelta de 15 m sube hasta ~1250 ppm
    const m = this.dist % 15;
    const objetivo = m >= 6 && m <= 9 ? 950 + 300 * (1 - Math.abs(m - 7.5) / 1.5) : 350;
    this.tds += (objetivo - this.tds) * 0.15 + (rnd() - 0.5) * 30;
    const rssi = -58 + (rnd() - 0.5) * 8 - (m > 12 ? 10 : 0);
    const perd = Math.max(0, (rssi < -64 ? 4 : 0.5) + (rnd() - 0.5));
    this.seq++;
    this.tablas.telemetria.push({
      _time: t,
      seq: this.seq,
      boya_ok: 1,
      distancia_m: r2(this.dist),
      velocidad_ms: r2(vel),
      rumbo_deg: r1(this.rumbo),
      tds_ppm: Math.round(this.tds),
      alarma: this.tds > TDS_FUGA ? 1 : 0,
      rssi_dbm: Math.round(rssi),
      perdidas_pct: r1(perd),
      simulado: 3,
    });

    // reglas de receptor.py
    if (!this.enZona && this.tds > TDS_FUGA) {
      this.enZona = true;
      this.fuga(t, "tds", 1);
    } else if (this.enZona && this.tds < TDS_SALIDA) {
      this.enZona = false;
    }
    const vuelta = Math.floor(this.dist / 15);
    for (const f of FUGAS_CAMARA) {
      const x = vuelta * 15 + f;
      const clave = `${vuelta}:${f}`;
      if (antes < x && this.dist >= x && !this.camaraVista.has(clave)) {
        this.camaraVista.add(clave);
        this.fuga(t, "camara", r2(0.6 + rnd() * 0.35));
      }
    }
    if (t >= this.tDeteccion) {
      this.deteccion ^= 1;
      this.tablas.eventos.push({ _time: t, boton: "deteccion", activo: this.deteccion });
      this.tDeteccion += DETECCION_MS;
    }
  }

  private estadoPi(t: number) {
    const rnd = this.rnd;
    const det = this.manual ? this.detExterna : this.cercaDeFuga() ? 1 : 0;
    this.tablas.estado_pi.push({
      _time: t,
      temp_cpu: r1(52 + 6 * Math.sin((t - this.inicio) / 90_000) + (rnd() - 0.5) * 1.5),
      internet: 1,
      tailscale: 1,
      gopro: 1,
      coral: 1,
      fps_inferencia: r1(14 + (rnd() - 0.5) * 2),
      detecciones: det,
    });
  }

  /**
   * Telemetría que manda el túnel simulado (modo manual). Desde la primera llamada la corrida deja de
   * inventar su recorrido. Aplica las reglas de receptor.py al TDS. Regresa el nombre de la foto si hubo fuga por TDS.
   */
  externo(t: number, e: { dist: number; vel: number; rumbo: number; tds: number; det: number }): string | null {
    if (!this.manual) {
      // desde aquí la corrida es solo del visitante: se borra el recorrido inventado hasta ahora
      this.manual = true;
      this.tablas.telemetria = [];
      this.tablas.fugas = [];
      this.tablas.eventos = [];
      this.enZona = false;
      this.fotos = 0;
      this.tPi = Math.max(this.tPi, t);
    }
    this.avanzar(t);
    this.dist = e.dist;
    this.tds = e.tds;
    this.rumbo = e.rumbo;
    this.detExterna = e.det;
    this.seq++;
    const rssi = -56 + (this.rnd() - 0.5) * 6;
    this.tablas.telemetria.push({
      _time: t,
      seq: this.seq,
      boya_ok: 1,
      distancia_m: r2(e.dist),
      velocidad_ms: r2(e.vel),
      rumbo_deg: r1(e.rumbo),
      tds_ppm: Math.round(e.tds),
      alarma: e.tds > TDS_FUGA ? 1 : 0,
      rssi_dbm: Math.round(rssi),
      perdidas_pct: r1(Math.max(0, 0.4 + (this.rnd() - 0.5) * 0.6)),
      simulado: 3,
    });
    if (!this.enZona && e.tds > TDS_FUGA) {
      this.enZona = true;
      return this.fuga(t, "tds", 1);
    }
    if (this.enZona && e.tds < TDS_SALIDA) this.enZona = false;
    return null;
  }

  hayFugaCerca(metro: number, radio: number): boolean {
    return this.tablas.fugas.some((f) => f.origen === "camara" && Math.abs((f.distancia_m as number) - metro) < radio);
  }

  get esManual() {
    return this.manual;
  }

  /** La boya está a menos de 0.4 m de un punto donde «la cámara» ve fuga. */
  cercaDeFuga(): boolean {
    const m = this.dist % 15;
    return FUGAS_CAMARA.some((f) => Math.abs(m - f) < 0.4);
  }

  fuga(t: number, origen: "camara" | "tds" | "manual", confianza: number, distancia = this.dist): string {
    this.fotos++;
    const foto = `${this.id}_${origen}_${this.fotos}.jpg`;
    this.tablas.fugas.push({
      _time: t,
      origen,
      distancia_m: r2(distancia),
      confianza,
      tds_ppm: Math.round(this.tds),
      foto,
    });
    return foto;
  }

  get numFotos() {
    return this.fotos;
  }

  /** Filas de un measurement con start <= _time < stop. */
  filas(meas: Meas, start: number, stop: number): Fila[] {
    return this.tablas[meas].filter((f) => f._time >= start && f._time < stop);
  }

  primera(): number {
    return this.inicio;
  }

  ultima(): number {
    const t = this.tablas.telemetria;
    return t.length ? t[t.length - 1]._time : this.inicio;
  }
}

// ─── Flux mínimo: solo lo que arma queries.ts ───

/** "-30d", "2026-10-29T12:00:00.000Z" → ms. */
function tiempoFlux(s: string, ahora: number): number {
  const rel = /^-(\d+)(ms|s|m|h|d)$/.exec(s);
  if (rel) {
    const k = { ms: 1, s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 }[rel[2] as "ms"];
    return ahora - Number(rel[1]) * k;
  }
  return Date.parse(s);
}

export function responder(flux: string, corridas: Corrida[], ahora: number): Fila[] {
  for (const c of corridas) c.avanzar(ahora);
  const rango = /range\(start: ([^,)]+)(?:, stop: ([^)]+))?\)/.exec(flux);
  const start = rango ? tiempoFlux(rango[1].trim(), ahora) : -Infinity;
  const stop = rango?.[2] ? tiempoFlux(rango[2].trim(), ahora) : Infinity;

  // lista de corridas: runsFlux(bucket, "first" | "last")
  const cual = /\|> (first|last)\(\)/.exec(flux)?.[1];
  if (cual) {
    return corridas
      .filter((c) => c.ultima() >= start)
      .map((c) => ({ _time: cual === "first" ? c.primera() : c.ultima(), corrida: c.id }));
  }

  const meas = /r\._measurement == "(\w+)"/.exec(flux)?.[1] as Meas | undefined;
  const id = /r\["corrida"\] == "([^"]+)"/.exec(flux)?.[1];
  const c = corridas.find((x) => x.id === id);
  if (!meas || !c) return [];
  return c.filas(meas, start, stop);
}

/** Filas → CSV anotado (una sola tabla con todas las columnas, como después de pivot + group). */
export function csvAnotado(filas: Fila[]): string {
  const cols: string[] = [];
  const tipos = new Map<string, string>();
  for (const f of filas)
    for (const [k, v] of Object.entries(f)) {
      if (k === "_time") continue;
      if (!tipos.has(k)) cols.push(k);
      if (typeof v === "number") tipos.set(k, "double");
      else if (!tipos.has(k)) tipos.set(k, "string");
    }
  const celda = (v: Valor | undefined) => {
    if (v === null || v === undefined) return "";
    const s = String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lineas = [
    ["#datatype", "string", "long", "dateTime:RFC3339", ...cols.map((k) => tipos.get(k)!)].join(","),
    ["#group", "false", "false", "false", ...cols.map(() => "false")].join(","),
    ["#default", "_result", "", "", ...cols.map(() => "")].join(","),
    ["", "result", "table", "_time", ...cols].join(","),
    ...filas.map((f) =>
      ["", "", "0", new Date(f._time).toISOString(), ...cols.map((k) => celda(f[k]))].join(","),
    ),
  ];
  return lineas.join("\r\n") + "\r\n\r\n";
}

// ─── Video ───

/**
 * «Video» de la GoPro: el interior de un tubo con anillos que se acercan (SVG con animación SMIL).
 * Es una sola imagen que el navegador no vuelve a pedir, así que no lleva datos que cambien: la
 * distancia y las detecciones ya las dibuja la página encima.
 */
const SVG_VIDEO = `<svg xmlns="http://www.w3.org/2000/svg" width="432" height="240" viewBox="0 0 432 240">
<defs><radialGradient id="g"><stop offset="0" stop-color="#05080a"/><stop offset="1" stop-color="#2b3d47"/></radialGradient></defs>
<rect width="432" height="240" fill="url(#g)"/>
${[0, 1, 2, 3, 4]
  .map(
    (i) => `<ellipse cx="216" cy="120" rx="20" ry="11" fill="none" stroke="#7fa6b8" stroke-width="3">
  <animate attributeName="rx" values="20;260" dur="2.5s" begin="${-i * 0.5}s" repeatCount="indefinite"/>
  <animate attributeName="ry" values="11;145" dur="2.5s" begin="${-i * 0.5}s" repeatCount="indefinite"/>
  <animate attributeName="stroke-opacity" values="0.1;0.9" dur="2.5s" begin="${-i * 0.5}s" repeatCount="indefinite"/>
</ellipse>`,
  )
  .join("\n")}
<text x="12" y="228" font-family="monospace" font-size="13" fill="#cfe3ec">DEMO</text>
</svg>`;

function svgFoto(nombre: string): string {
  const n = nombre.replace(/[<>&"]/g, "");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="432" height="240" viewBox="0 0 432 240">
<rect width="432" height="240" fill="#1d2a31"/>
<circle cx="216" cy="110" r="70" fill="none" stroke="#7fa6b8" stroke-width="6"/>
<path d="M200 100 q16 -40 32 0 a16 16 0 1 1 -32 0z" fill="#3fa9f5"/>
<text x="216" y="215" font-family="monospace" font-size="12" fill="#cfe3ec" text-anchor="middle">${n}</text>
</svg>`;
}

// ─── Respuestas (las usan el plugin de Vite y el service worker de la demo en GitHub Pages) ───

export interface Respuesta {
  status: number;
  tipo: string;
  cuerpo: string | Uint8Array<ArrayBuffer>;
}

const resp = (status: number, tipo: string, cuerpo: string | Uint8Array<ArrayBuffer>): Respuesta => ({ status, tipo, cuerpo });

/** JPEG en base64 (sin el prefijo data:) → bytes. */
function deBase64(b64: string): Uint8Array<ArrayBuffer> {
  const s = atob(b64.replace(/^data:[^,]*,/, ""));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

interface EstadoSim {
  dist: number;
  vel: number;
  rumbo: number;
  tds: number;
  dets?: { clase: string; score: number; x: number; y: number; w: number; h: number }[];
  cuadro?: string; // JPEG en base64 del cuadro actual (para Marcar fuga y las fugas por TDS)
  sesion?: string; // cada vez que se abre la página: una sesión nueva empieza una corrida nueva
}

/** Detección de ejemplo cerca de cada fuga de «cámara». */
const DETECCION = { clase: "fuga", score: 0.82, x: 0.58, y: 0.5, w: 0.21, h: 0.25 };

/**
 * Todo el «backend» de la demo: InfluxDB, servicio de video y config.json con datos inventados.
 * `inicioViva` es cuándo arranca la corrida en vivo (por defecto 20 s antes de crearla, para que ya
 * haya datos); la vieja duró 4 min y terminó 1 h antes de que arrancara la viva.
 */
export class Demo {
  readonly corridas: Corrida[];
  private viva: Corrida;
  /** Fotos reales que manda el túnel simulado (nombre → JPEG). */
  private fotos = new Map<string, Uint8Array<ArrayBuffer>>();
  private ultimoCuadro: Uint8Array<ArrayBuffer> | null = null;
  private detsSim: NonNullable<EstadoSim["dets"]> = [];
  private sesion: string | null = null;

  constructor(ahora = Date.now(), inicioViva = ahora - 20_000) {
    const vieja = new Corrida(inicioViva - 3_600_000 - 240_000, inicioViva - 3_600_000);
    this.viva = new Corrida(inicioViva);
    this.corridas = [vieja, this.viva];
  }

  /** `ruta` sin el prefijo del sitio: "/config.json", "/api/v2/query", "/video/estado"… */
  atender(metodo: string, ruta: string, cuerpo: string, ahora = Date.now()): Respuesta {
    if (ruta === "/config.json")
      return resp(200, "application/json", JSON.stringify({ org: "ductobot", bucket: "ductobot", grafanaUrl: "", demo: true }));

    if (ruta === "/api/v2/query") {
      if (metodo !== "POST") return resp(403, "text/plain", "Solo POST /api/v2/query");
      try {
        const { query } = JSON.parse(cuerpo) as { query: string };
        return resp(200, "text/csv", csvAnotado(responder(query, this.corridas, ahora)));
      } catch (e) {
        return resp(400, "application/json", JSON.stringify({ message: String(e) }));
      }
    }

    if (ruta === "/sim/estado" || ruta === "/sim/fuga") {
      if (metodo !== "POST") return resp(403, "text/plain", "Solo POST");
      let e: EstadoSim & { origen?: "camara" | "manual"; confianza?: number; distancia?: number; foto?: string };
      try {
        e = JSON.parse(cuerpo);
      } catch (err) {
        return resp(400, "application/json", JSON.stringify({ message: String(err) }));
      }
      if (ruta === "/sim/estado") {
        if (e.sesion && e.sesion !== this.sesion) {
          // otra visita (o una recarga): la anterior queda como corrida para revisar y empieza una nueva
          if (this.sesion !== null || this.viva.esManual) {
            this.viva = new Corrida(Math.max(ahora, this.viva.ultima() + 1000));
            this.corridas.push(this.viva);
          }
          this.sesion = e.sesion;
          this.detsSim = [];
        }
        if (e.cuadro) this.ultimoCuadro = deBase64(e.cuadro);
        this.detsSim = e.dets ?? [];
        const fotoTds = this.viva.externo(ahora, { dist: e.dist, vel: e.vel, rumbo: e.rumbo, tds: e.tds, det: this.detsSim.length });
        if (fotoTds && this.ultimoCuadro) this.fotos.set(fotoTds, this.ultimoCuadro);
        return resp(200, "application/json", JSON.stringify({ corrida: this.viva.id }));
      }
      // una fuga de cámara a menos de 0.5 m de otra ya registrada es la misma (por si la página la manda dos veces)
      if ((e.origen ?? "camara") === "camara" && e.distancia !== undefined && this.viva.hayFugaCerca(e.distancia, 0.5))
        return resp(200, "application/json", JSON.stringify({ foto: null, repetida: true }));
      const foto = this.viva.fuga(ahora, e.origen ?? "camara", e.confianza ?? 1, e.distancia);
      if (e.foto) this.fotos.set(foto, deBase64(e.foto));
      return resp(200, "application/json", JSON.stringify({ foto }));
    }

    if (!ruta.startsWith("/video/")) return resp(404, "text/plain", "no existe");
    const v = ruta.slice("/video".length);
    const viva = this.viva;
    viva.avanzar(ahora);
    if (metodo === "POST" && v === "/captura") {
      const foto = viva.fuga(ahora, "manual", 1);
      if (viva.esManual && this.ultimoCuadro) this.fotos.set(foto, this.ultimoCuadro);
      return resp(200, "application/json", JSON.stringify({ foto }));
    }
    if (metodo !== "GET" && metodo !== "HEAD") return resp(403, "text/plain", "Video: solo GET");
    const dets = viva.esManual ? this.detsSim : viva.cercaDeFuga() ? [DETECCION] : [];
    if (v === "/estado")
      return resp(
        200,
        "application/json",
        JSON.stringify({
          conectada: true,
          fps: 15,
          ancho: 432,
          alto: 240,
          detector: viva.esManual ? "filtro" : "demo",
          detecciones: dets,
          fotos: viva.numFotos,
        }),
      );
    if (v === "/detecciones") return resp(200, "application/json", JSON.stringify({ cuadro: 0, detecciones: dets }));
    if (v === "/stream.mjpg" || v === "/snapshot.jpg") return resp(200, "image/svg+xml", SVG_VIDEO);
    if (v.startsWith("/fotos/")) {
      const nombre = decodeURIComponent(v.slice(7));
      const jpg = this.fotos.get(nombre);
      return jpg ? resp(200, "image/jpeg", jpg) : resp(200, "image/svg+xml", svgFoto(nombre));
    }
    return resp(404, "text/plain", "no existe");
  }
}

// ─── Plugin de Vite (npm run demo) ───

function leerCuerpo(req: IncomingMessage): Promise<string> {
  return new Promise((ok, mal) => {
    let s = "";
    req.on("data", (c) => (s += c));
    req.on("end", () => ok(s));
    req.on("error", mal);
  });
}

export function simulador(): Plugin {
  const demo = new Demo();
  const rutas = ["/config.json", "/api/v2/query", "/video/", "/sim/"];

  return {
    name: "ductobot-demo",
    configureServer(server) {
      server.config.logger.info("\n  Modo demo: datos simulados, sin InfluxDB ni la Pi.\n");
      server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
        const ruta = (req.url ?? "/").split("?")[0];
        if (!rutas.some((r) => ruta === r || (r.endsWith("/") && ruta.startsWith(r)))) return next();
        const cuerpo = req.method === "POST" ? await leerCuerpo(req) : "";
        const r = demo.atender(req.method ?? "GET", ruta, cuerpo);
        res.statusCode = r.status;
        res.setHeader("Content-Type", r.tipo);
        res.setHeader("Cache-Control", "no-store");
        res.end(r.cuerpo);
      });
    },
  };
}
