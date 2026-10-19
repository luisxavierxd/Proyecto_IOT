// Huecos de tiempo en las series (reinicio del coche o del receptor, pérdida de señal).

/** Más de esto entre dos muestras seguidas (reinicio, pérdida de señal) se dibuja como hueco. */
export const GAP_MS = 5000;

/**
 * Pasa x a segundos e inserta un punto vacío donde hay un hueco largo, para que uPlot no una
 * con una recta dos tramos separados. Los NaN sueltos dentro de un tramo se rellenan con la
 * muestra anterior (un campo que no vino en esa fila no corta la línea).
 */
export function withGaps(x: Float64Array, ys: Float64Array[]): [Float64Array, (number | null)[][]] {
  const xs: number[] = [];
  const out: (number | null)[][] = ys.map(() => []);
  const last: number[] = ys.map(() => NaN);
  for (let i = 0; i < x.length; i++) {
    if (i > 0 && x[i] - x[i - 1] > GAP_MS) {
      xs.push((x[i - 1] + 1) / 1000);
      out.forEach((o, k) => {
        o.push(null);
        last[k] = NaN;
      });
    }
    xs.push(x[i] / 1000);
    ys.forEach((y, k) => {
      const v = y[i];
      if (Number.isFinite(v)) last[k] = v;
      out[k].push(Number.isFinite(last[k]) ? last[k] : null);
    });
  }
  return [Float64Array.from(xs), out];
}

