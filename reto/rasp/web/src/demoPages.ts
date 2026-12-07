// Solo en la demo de GitHub Pages (vite build --mode pages): registra el service worker que simula la
// Pi (demo/sw.ts) y espera a que controle la página antes de montarla; si no, las primeras consultas
// irían a Pages y darían 404.
export async function iniciarDemoPages(): Promise<void> {
  if (!("serviceWorker" in navigator)) throw new Error("Este navegador no tiene service workers: la demo no puede correr.");
  await navigator.serviceWorker.register("./sw.js", { scope: "./" });
  await navigator.serviceWorker.ready;
  if (navigator.serviceWorker.controller) return;
  // primera visita: el worker se activa y toma la página con clients.claim()
  await new Promise<void>((ok) => navigator.serviceWorker.addEventListener("controllerchange", () => ok(), { once: true }));
}
