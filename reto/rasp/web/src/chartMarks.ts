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
