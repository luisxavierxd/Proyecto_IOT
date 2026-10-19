// Líneas horizontales de umbral (600 / 900 ppm…) dibujadas sobre una gráfica de uPlot.
import type uPlot from "uplot";

export interface HMark {
  value: number;
  color: string;
  label?: string;
}

/** Dibuja cada umbral como línea punteada a lo ancho del área de trazo, con su etiqueta. */
export function drawHMarks(u: uPlot, marks: HMark[], scale = "y") {
  const { left, top, width, height } = u.bbox;
  const g = u.ctx;
  const dpr = devicePixelRatio;
  for (const m of marks) {
    const y = u.valToPos(m.value, scale, true);
    if (!Number.isFinite(y) || y < top || y > top + height) continue;
    g.save();
    g.strokeStyle = m.color;
    g.lineWidth = 1.5 * dpr;
    g.setLineDash([6 * dpr, 4 * dpr]);
    g.beginPath();
    g.moveTo(left, y);
    g.lineTo(left + width, y);
    g.stroke();
    if (m.label) {
      g.setLineDash([]);
      g.fillStyle = m.color;
      g.font = `600 ${12 * dpr}px 'Barlow Semi Condensed', sans-serif`;
      g.textAlign = "right";
      g.textBaseline = "bottom";
      g.fillText(m.label, left + width - 4 * dpr, y - 2 * dpr);
    }
    g.restore();
  }
}

/** Línea vertical (instante o posición actual). */
export function drawVLine(u: uPlot, x: number, color: string) {
  const px = u.valToPos(x, "x", true);
  const { left, top, width, height } = u.bbox;
  if (!Number.isFinite(px) || px < left || px > left + width) return;
  const g = u.ctx;
  g.save();
  g.strokeStyle = color;
  g.lineWidth = 2 * devicePixelRatio;
  g.beginPath();
  g.moveTo(px, top);
  g.lineTo(px, top + height);
  g.stroke();
  g.restore();
}

export interface VMark {
  x: number; // valor en la escala x
  color: string;
  selected?: boolean;
}

/** Marcas verticales de fugas: línea punteada de arriba a abajo con un triángulo arriba (más gruesa si está seleccionada). */
export function drawVMarks(u: uPlot, marks: VMark[]) {
  const { left, top, width, height } = u.bbox;
  const g = u.ctx;
  const dpr = devicePixelRatio;
  for (const m of marks) {
    const px = u.valToPos(m.x, "x", true);
    if (!Number.isFinite(px) || px < left || px > left + width) continue;
    const s = (m.selected ? 7 : 5) * dpr;
    g.save();
    g.strokeStyle = m.color;
    g.fillStyle = m.color;
    g.lineWidth = (m.selected ? 2.5 : 1.5) * dpr;
    g.setLineDash(m.selected ? [] : [3 * dpr, 3 * dpr]);
    g.beginPath();
    g.moveTo(px, top);
    g.lineTo(px, top + height);
    g.stroke();
    g.setLineDash([]);
    g.beginPath();
    g.moveTo(px - s, top);
    g.lineTo(px + s, top);
    g.lineTo(px, top + s * 1.4);
    g.closePath();
    g.fill();
    g.restore();
  }
}
