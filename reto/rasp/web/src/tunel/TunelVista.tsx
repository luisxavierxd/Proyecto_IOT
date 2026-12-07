// La cámara de la boya en el túnel simulado de la demo (GitHub Pages y `npm run demo`), en lugar del video de la
// GoPro. El visitante maneja la boya; el filtro de hoyos corre en un worker sobre cada cuadro y cada fuga nueva se
// manda al simulador (service worker) con su metro y su foto, igual que hace el receptor en la Pi.
// Diseño: demo/DISENO_TUNEL.md
import { useEffect, useRef, useState } from "react";
import { ALTO, ANCHO, crearTablas, enRoi, pintar, type Vista } from "./camara";
import type { Deteccion } from "./filtro";
import type { PedidoFiltro, RespuestaFiltro } from "./filtro.worker";
import { azar, crearPared, LARGO_M } from "./pared";

const VEL_MAX = 0.4; // m/s: más rápido, el filtro (persistencia 3 de 5 cuadros) se salta hoyos
const VEL_AUTO = 0.25;
const ACEL = 0.6; // m/s²
const GIRO_VEL = 1.2; // rad/s
const MISMA_FUGA_M = 0.5; // el receptor usa 0.3 m; aquí el metro de la caja varía más al acercarse al hoyo
const ESTADO_MS = 500;
const CUADRO_MS = 1000;

// Estado de la boya y fugas ya registradas: viven fuera del componente para que, si el panel se vuelve a montar
// (cambio de tablero, de pestaña o de tamaño), la boya siga donde iba y no se registre otra vez la misma fuga.
// ?metro=N en la dirección arranca la boya en ese metro (para presentar o probar sin esperar).
const fugas: number[] = [];
const SESION = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
interface Fisica {
  metro: number;
  vel: number;
  giro: number;
  auto: boolean;
  teclas: Set<string>;
}

const fisica: Fisica = {
  metro: Math.max(0, Math.min(LARGO_M - 1, Number(new URLSearchParams(location.search).get("metro")) || 0)),
  vel: VEL_AUTO,
  giro: 0,
  auto: true,
  teclas: new Set(),
};

/** TDS a lo largo del tubo: base limpia y una campana cerca de cada hoyo (algunas pasan de 900 ppm). */
function crearTds(hoyos: { metro: number }[]) {
  const rnd = azar(99);
  const picos = hoyos.map((h) => ({ metro: h.metro + 0.3, alto: 520 + rnd() * 450 }));
  return (metro: number) =>
    350 + picos.reduce((s, p) => s + p.alto * Math.exp(-(((metro - p.metro) / 0.7) ** 2)), 0) + (Math.random() - 0.5) * 24;
}

const pct = (v: number) => `${Math.round(v * 100)}%`;

function dibujarCajas(g: CanvasRenderingContext2D, dets: Deteccion[]) {
  g.lineWidth = 2;
  g.font = "bold 12px system-ui, sans-serif";
  for (const d of dets) {
    const x = d.x * ANCHO, y = d.y * ALTO, w = d.w * ANCHO, h = d.h * ALTO;
    g.strokeStyle = "rgba(0,0,0,0.6)";
    g.strokeRect(x - 1, y - 1, w + 2, h + 2);
    g.strokeStyle = "#ff4d4d";
    g.strokeRect(x, y, w, h);
    const txt = `hoyo ${pct(d.score)}`;
    const tw = g.measureText(txt).width + 8;
    const ty = y > 16 ? y - 16 : y + h;
    g.fillStyle = "#ff4d4d";
    g.fillRect(x, ty, tw, 15);
    g.fillStyle = "#fff";
    g.fillText(txt, x + 4, ty + 12);
  }
}

async function postJson(ruta: string, cuerpo: unknown): Promise<unknown> {
  const r = await fetch(ruta, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });
  return r.ok ? r.json() : null;
}

export function TunelVista() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const caja = useRef<HTMLDivElement>(null);
  const fis = useRef<Fisica>(fisica);
  const [auto, setAuto] = useState(fisica.auto);
  const [aviso, setAviso] = useState<string | null>(null);

  useEffect(() => {
    const cv = canvas.current;
    if (!cv) return;
    const g = cv.getContext("2d")!;
    const pared = crearPared(7);
    const tablas = crearTablas();
    const tds = crearTds(pared.hoyos);
    const img = g.createImageData(ANCHO, ALTO);
    const foto = document.createElement("canvas");
    foto.width = ANCHO;
    foto.height = ALTO;
    const gf = foto.getContext("2d")!;

    // el filtro en un worker; si no se puede, en este mismo hilo
    let worker: Worker | null = null;
    try {
      worker = new Worker(new URL("./filtro.worker.ts", import.meta.url), { type: "module" });
    } catch {
      worker = null;
    }
    const respaldo: { filtro: { detectar(r: Uint8ClampedArray, w: number, h: number): Deteccion[] } | null } = { filtro: null };
    if (!worker) void import("./filtro").then((m) => (respaldo.filtro = new m.FiltroHoyos()));

    let ocupado = false;
    let pedido = 0;
    const enviados = new Map<number, { vista: Vista; rgba: Uint8ClampedArray }>();
    let cajas: Deteccion[] = [];
    let cajasT = 0;
    let vivo = true;

    const registrar = (dets: Deteccion[], vista: Vista, rgba: Uint8ClampedArray) => {
      const validas: Deteccion[] = [];
      for (const d of dets) {
        const w = enRoi(tablas, vista, (d.x + d.w / 2) * ANCHO, (d.y + d.h / 2) * ALTO);
        if (!w) continue;
        validas.push(d);
        if (fugas.some((m) => Math.abs(m - w.metro) < MISMA_FUGA_M)) continue;
        fugas.push(w.metro);
        // foto: el cuadro analizado con la caja dibujada
        gf.putImageData(new ImageData(new Uint8ClampedArray(rgba), ANCHO, ALTO), 0, 0);
        dibujarCajas(gf, [d]);
        const jpg = foto.toDataURL("image/jpeg", 0.85);
        void postJson("./sim/fuga", { origen: "camara", confianza: d.score, distancia: w.metro, foto: jpg });
        setAviso(`Fuga detectada a ${w.metro.toFixed(1)} m`);
      }
      cajas = validas;
      cajasT = performance.now();
    };

    if (worker)
      worker.onmessage = (e: MessageEvent<RespuestaFiltro>) => {
        ocupado = false;
        const env = enviados.get(e.data.id);
        enviados.delete(e.data.id);
        if (env) registrar(e.data.dets, env.vista, env.rgba);
      };

    let ultimo = performance.now();
    let tiempo = 0;
    let estadoT = 0;
    let cuadroT = 0;
    let raf = 0;

    const paso = (ahora: number) => {
      if (!vivo) return;
      const dt = Math.min(0.1, (ahora - ultimo) / 1000);
      ultimo = ahora;
      tiempo += dt;
      const f = fis.current;
      const adelante = f.teclas.has("ArrowUp") || f.teclas.has("w");
      const atras = f.teclas.has("ArrowDown") || f.teclas.has("s");
      const objetivo = adelante ? VEL_MAX : atras ? -VEL_MAX * 0.75 : f.auto ? VEL_AUTO : 0;
      const dv = objetivo - f.vel;
      f.vel += Math.sign(dv) * Math.min(Math.abs(dv), ACEL * dt);
      f.metro = Math.max(0, Math.min(LARGO_M - 0.3, f.metro + f.vel * dt));
      if (f.metro <= 0 || f.metro >= LARGO_M - 0.3) f.vel = 0;
      if (f.teclas.has("ArrowLeft") || f.teclas.has("a")) f.giro -= GIRO_VEL * dt;
      if (f.teclas.has("ArrowRight") || f.teclas.has("d")) f.giro += GIRO_VEL * dt;

      const vista: Vista = { metro: f.metro, giro: f.giro, luz: true, tiempo };
      pintar(pared, tablas, vista, img.data);
      g.putImageData(img, 0, 0);
      if (ahora - cajasT < 600) dibujarCajas(g, cajas);

      // filtro: un cuadro a la vez (en cuanto termina el anterior)
      if (!ocupado) {
        const copia = new Uint8ClampedArray(img.data);
        if (worker) {
          ocupado = true;
          const id = ++pedido;
          enviados.set(id, { vista, rgba: copia });
          const envio = new Uint8ClampedArray(copia);
          const msg: PedidoFiltro = { id, w: ANCHO, h: ALTO, rgba: envio };
          worker.postMessage(msg, [envio.buffer]);
        } else if (respaldo.filtro) {
          registrar(respaldo.filtro.detectar(copia, ANCHO, ALTO), vista, copia);
        }
      }

      // estado al simulador cada 500 ms (y el cuadro cada segundo, para Marcar fuga y las fugas por TDS)
      if (ahora - estadoT >= ESTADO_MS) {
        estadoT = ahora;
        const cuadro = ahora - cuadroT >= CUADRO_MS ? cv.toDataURL("image/jpeg", 0.75) : undefined;
        if (cuadro) cuadroT = ahora;
        void postJson("./sim/estado", {
          dist: f.metro,
          vel: Math.abs(f.vel),
          rumbo: 90 + 4 * Math.sin(f.metro / 6) + (Math.random() - 0.5) * 2,
          tds: tds(f.metro),
          dets: ahora - cajasT < 600 ? cajas : [],
          cuadro,
          sesion: SESION,
        }).catch(() => undefined);
      }
      raf = requestAnimationFrame(paso);
    };
    raf = requestAnimationFrame(paso);

    return () => {
      vivo = false;
      cancelAnimationFrame(raf);
      worker?.terminate();
    };
  }, []);

  // teclado (con el panel enfocado) y rueda del mouse
  useEffect(() => {
    const el = caja.current;
    if (!el) return;
    const manual = () => {
      fis.current.auto = false;
      setAuto(false);
    };
    const abajo = (e: KeyboardEvent) => {
      if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "w", "a", "s", "d"].includes(e.key)) return;
      e.preventDefault();
      fis.current.teclas.add(e.key);
      manual();
    };
    const arriba = (e: KeyboardEvent) => fis.current.teclas.delete(e.key);
    const rueda = (e: WheelEvent) => {
      e.preventDefault();
      const f = fis.current;
      f.vel = Math.max(-VEL_MAX * 0.75, Math.min(VEL_MAX, f.vel - Math.sign(e.deltaY) * 0.08));
      manual();
    };
    el.addEventListener("keydown", abajo);
    el.addEventListener("keyup", arriba);
    el.addEventListener("blur", () => fis.current.teclas.clear());
    el.addEventListener("wheel", rueda, { passive: false });
    return () => {
      el.removeEventListener("keydown", abajo);
      el.removeEventListener("keyup", arriba);
      el.removeEventListener("wheel", rueda);
    };
  }, []);

  useEffect(() => {
    if (!aviso) return;
    const h = setTimeout(() => setAviso(null), 2500);
    return () => clearTimeout(h);
  }, [aviso]);

  const boton = (tecla: string, etiqueta: string, titulo: string) => (
    <button
      type="button"
      className="tunel-btn"
      aria-label={titulo}
      title={titulo}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        fis.current.teclas.add(tecla);
        fis.current.auto = false;
        setAuto(false);
      }}
      onPointerUp={() => fis.current.teclas.delete(tecla)}
      onPointerCancel={() => fis.current.teclas.delete(tecla)}
    >
      {etiqueta}
    </button>
  );

  return (
    <div ref={caja} className="tunel" tabIndex={0} aria-label="Cámara de la boya en el túnel simulado. Flechas para avanzar y girar.">
      <canvas ref={canvas} className="video-img" width={ANCHO} height={ALTO} />
      <div className="tunel-controles">
        {boton("ArrowLeft", "◀", "Girar a la izquierda")}
        {boton("ArrowUp", "▲", "Avanzar")}
        {boton("ArrowDown", "▼", "Retroceder")}
        {boton("ArrowRight", "▶", "Girar a la derecha")}
        <button
          type="button"
          className={`tunel-btn auto ${auto ? "on" : ""}`}
          title="La boya avanza sola con la corriente"
          onClick={() => {
            const f = fis.current;
            f.auto = !f.auto;
            setAuto(f.auto);
            canvas.current?.parentElement?.focus();
          }}
        >
          Auto
        </button>
      </div>
      {aviso && (
        <p className="tunel-aviso" role="status">
          {aviso}
        </p>
      )}
    </div>
  );
}
