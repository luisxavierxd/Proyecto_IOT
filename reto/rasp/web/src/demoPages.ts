// Solo en la demo de GitHub Pages (vite build --mode pages): registra el service worker que simula la
// Pi (demo/sw.ts) y espera a que controle la página antes de montarla; si no, las primeras consultas
// irían a Pages y darían 404. Si el navegador tenía guardada una versión vieja del simulador, espera a
// la nueva (sw.ts hace skipWaiting y clients.claim), para no arrancar con rutas que la vieja no conoce.
export async function iniciarDemoPages(): Promise<void> {
  if (!("serviceWorker" in navigator)) throw new Error("Este navegador no tiene service workers: la demo no puede correr.");
  const sw = navigator.serviceWorker;
  const cambio = () => new Promise<void>((ok) => sw.addEventListener("controllerchange", () => ok(), { once: true }));
  const reg = await sw.register("./sw.js", { scope: "./" });
  await reg.update().catch(() => undefined);
  if (reg.installing || reg.waiting) {
    // hay una versión nueva instalándose: toma el control en cuanto se activa (con tope de 5 s)
    await Promise.race([cambio(), new Promise((ok) => setTimeout(ok, 5000))]);
  }
  await sw.ready;
  if (sw.controller) return;
  // primera visita: el worker se activa y toma la página con clients.claim()
  await cambio();
}
