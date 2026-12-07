// Corre el filtro de hoyos en otro hilo para que la animación del túnel no se trabe.
import { FiltroHoyos, type Deteccion } from "./filtro";

export interface PedidoFiltro {
  id: number;
  w: number;
  h: number;
  rgba: Uint8ClampedArray;
}

export interface RespuestaFiltro {
  id: number;
  dets: Deteccion[];
  ms: number;
}

const filtro = new FiltroHoyos();
const responder = self as unknown as { postMessage(m: RespuestaFiltro): void };

self.onmessage = (e: MessageEvent<PedidoFiltro>) => {
  const t0 = performance.now();
  const dets = filtro.detectar(e.data.rgba, e.data.w, e.data.h);
  responder.postMessage({ id: e.data.id, dets, ms: performance.now() - t0 });
};
