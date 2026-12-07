// Service worker de la demo publicada en GitHub Pages (npm run build:pages). Pages solo sirve archivos,
// así que este worker hace de InfluxDB, del servicio de video y de config.json dentro del navegador,
// con el mismo simulador que `npm run demo` (demo/simulador.ts). Contesta también las imágenes
// (video/stream.mjpg y video/fotos/*), que el navegador pide sin pasar por fetch() de la página.
//
// La corrida en vivo arranca al inicio del bloque de 5 min (así no amanece con demasiadas fugas): si el navegador
// apaga el worker y lo vuelve a prender dentro del mismo bloque, la corrida conserva su nombre y sus datos (solo
// se pierden las fugas marcadas a mano); en otro bloque empieza una corrida nueva y la página la sigue sola.
import { Demo } from "./simulador.ts";

// Tipos mínimos del service worker (este archivo se revisa con tsconfig.node, sin la lib WebWorker).
interface EventoFetch {
  request: Request;
  respondWith(r: Promise<Response> | Response): void;
}
interface EventoEspera {
  waitUntil(p: Promise<unknown>): void;
}
interface Worker {
  registration: { scope: string };
  clients: { claim(): Promise<void> };
  skipWaiting(): Promise<void>;
  addEventListener(tipo: "fetch", f: (e: EventoFetch) => void): void;
  addEventListener(tipo: "install" | "activate", f: (e: EventoEspera) => void): void;
}
const sw = globalThis as unknown as Worker;

const BLOQUE = 5 * 60_000;
const demo = new Demo(Date.now(), Math.floor(Date.now() / BLOQUE) * BLOQUE - 20_000);
const RUTAS = ["/config.json", "/api/v2/query"];

sw.addEventListener("install", (e) => e.waitUntil(sw.skipWaiting()));
sw.addEventListener("activate", (e) => e.waitUntil(sw.clients.claim()));

sw.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  const scope = new URL(sw.registration.scope); // https://<usuario>.github.io/Proyecto_IOT/
  const base = scope.pathname;
  if (url.origin !== scope.origin || !url.pathname.startsWith(base)) return;
  const ruta = "/" + url.pathname.slice(base.length);
  if (!RUTAS.includes(ruta) && !ruta.startsWith("/video/") && !ruta.startsWith("/sim/")) return; // la página: la red
  e.respondWith(
    (async () => {
      const cuerpo = e.request.method === "POST" ? await e.request.text() : "";
      const r = demo.atender(e.request.method, ruta, cuerpo);
      return new Response(r.cuerpo, { status: r.status, headers: { "Content-Type": r.tipo, "Cache-Control": "no-store" } });
    })(),
  );
});
