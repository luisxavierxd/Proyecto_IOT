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
/** Cada cuánto alguien presiona el botón de la luz en la tablet. */
const LUZ_MS = 45_000;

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
  private luz = 0;
  private tLuz: number;
  private fotos = 0;

  constructor(inicio: number, fin = Infinity) {
    this.inicio = inicio;
    this.fin = fin;
    this.id = idCorrida(inicio);
    this.rnd = azar(inicio % 2 ** 31);
    this.tTel = inicio;
    this.tPi = inicio;
    this.tLuz = inicio + LUZ_MS / 3;
  }

  /** Genera todo lo que falte hasta `ahora`. */
  avanzar(ahora: number) {
    const hasta = Math.min(ahora, this.fin);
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
    if (t >= this.tLuz) {
      this.luz ^= 1;
      this.tablas.eventos.push({ _time: t, boton: "luz", activo: this.luz });
      this.tLuz += LUZ_MS;
    }
  }

  private estadoPi(t: number) {
    const rnd = this.rnd;
    const det = this.cercaDeFuga() ? 1 : 0;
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

  /** La boya está a menos de 0.4 m de un punto donde «la cámara» ve fuga. */
  cercaDeFuga(): boolean {
    const m = this.dist % 15;
    return FUGAS_CAMARA.some((f) => Math.abs(m - f) < 0.4);
  }

  fuga(t: number, origen: "camara" | "tds" | "manual", confianza: number): string {
    this.fotos++;
    const foto = `${this.id}_${origen}_${this.fotos}.jpg`;
    this.tablas.fugas.push({
      _time: t,
      origen,
      distancia_m: r2(this.dist),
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

// ─── Plugin ───

function leerCuerpo(req: IncomingMessage): Promise<string> {
  return new Promise((ok, mal) => {
    let s = "";
    req.on("data", (c) => (s += c));
    req.on("end", () => ok(s));
    req.on("error", mal);
  });
}

function enviar(res: ServerResponse, status: number, tipo: string, cuerpo: string) {
  res.statusCode = status;
  res.setHeader("Content-Type", tipo);
  res.setHeader("Cache-Control", "no-store");
  res.end(cuerpo);
}

export function simulador(): Plugin {
  const ahora = Date.now();
  // la corrida vieja terminó hace 1 h y duró 4 min; la nueva arranca 20 s antes para que ya haya datos
  const vieja = new Corrida(ahora - 3_600_000 - 240_000, ahora - 3_600_000);
  const viva = new Corrida(ahora - 20_000);
  const corridas = [vieja, viva];

  return {
    name: "ductobot-demo",
    configureServer(server) {
      server.config.logger.info("\n  Modo demo: datos simulados, sin InfluxDB ni la Pi.\n");

      server.middlewares.use("/config.json", (_req, res) =>
        enviar(res, 200, "application/json", JSON.stringify({ org: "ductobot", bucket: "ductobot", grafanaUrl: "" })),
      );

      server.middlewares.use("/api/v2/query", async (req, res) => {
        if (req.method !== "POST") return enviar(res, 403, "text/plain", "Solo POST /api/v2/query");
        try {
          const { query } = JSON.parse(await leerCuerpo(req)) as { query: string };
          enviar(res, 200, "text/csv", csvAnotado(responder(query, corridas, Date.now())));
        } catch (e) {
          enviar(res, 400, "application/json", JSON.stringify({ message: String(e) }));
        }
      });

      server.middlewares.use("/video", async (req, res) => {
        const ruta = (req.url ?? "/").split("?")[0];
        viva.avanzar(Date.now());
        if (req.method === "POST" && ruta === "/captura") {
          const foto = viva.fuga(Date.now(), "manual", 1);
          return enviar(res, 200, "application/json", JSON.stringify({ foto }));
        }
        if (req.method !== "GET" && req.method !== "HEAD") return enviar(res, 403, "text/plain", "Video: solo GET");
        if (ruta === "/estado") {
          const det = viva.cercaDeFuga();
          return enviar(
            res,
            200,
            "application/json",
            JSON.stringify({
              conectada: true,
              fps: 15,
              ancho: 432,
              alto: 240,
              detector: "demo",
              detecciones: det ? [{ clase: "fuga", score: 0.82, x: 0.58, y: 0.5, w: 0.21, h: 0.25 }] : [],
              fotos: viva.numFotos,
            }),
          );
        }
        if (ruta === "/detecciones") {
          const det = viva.cercaDeFuga();
          return enviar(
            res,
            200,
            "application/json",
            JSON.stringify({ cuadro: 0, detecciones: det ? [{ clase: "fuga", score: 0.82, x: 0.58, y: 0.5, w: 0.21, h: 0.25 }] : [] }),
          );
        }
        if (ruta === "/stream.mjpg" || ruta === "/snapshot.jpg")
          return enviar(res, 200, "image/svg+xml", SVG_VIDEO);
        if (ruta.startsWith("/fotos/"))
          return enviar(res, 200, "image/svg+xml", svgFoto(decodeURIComponent(ruta.slice(7))));
        enviar(res, 404, "text/plain", "no existe");
      });
    },
  };
}
