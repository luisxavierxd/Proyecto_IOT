import { useEffect, useRef } from "react";
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import { drawHMarks, drawVLine, type HMark } from "./chartMarks";
import { withGaps } from "./gaps";
import { useThemeColors } from "./theme";

export interface SeriesSpec {
  key: string; // "measurement:campo"
  label: string;
  color: string;
  dashed?: boolean;
}

interface Props {
  x: Float64Array; // ms epoch
  ys: Float64Array[];
  series: SeriesSpec[];
  time: number; // ms
  onSeek: (t: number) => void;
  marks?: HMark[]; // umbrales horizontales
  height?: number; // sin altura: llena el contenedor (paneles del tablero)
}

const FONT = "13px 'Open Sans', sans-serif";

/** Gráfica de tiempo con uPlot (eje en hora local); el cursor del instante se dibuja en un hook. */
export function Chart({ x, ys, series, time, onSeek, marks, height }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const plot = useRef<uPlot | null>(null);
  const seek = useRef(onSeek);
  const timeRef = useRef(time);
  const c = useThemeColors(); // al cambiar de tema se vuelve a crear con los colores nuevos

  // antes de crear la gráfica, para que el primer dibujo ya use el instante actual
  useEffect(() => {
    seek.current = onSeek;
    timeRef.current = time;
    plot.current?.redraw(false);
  }, [onSeek, time]);

  useEffect(() => {
    const el = host.current!;
    const h = () => height ?? Math.max(80, el.clientHeight);
    const [xs, yz] = withGaps(x, ys); // uPlot usa segundos; huecos largos cortan la línea
    const opts: uPlot.Options = {
      width: el.clientWidth || 600,
      height: h(),
      legend: { show: false },
      cursor: { drag: { x: false, y: false }, points: { show: false } },
      scales: { x: { time: true } },
      axes: [
        { stroke: c.ink2, grid: { stroke: c.grid, width: 1 }, ticks: { show: false }, font: FONT },
        { stroke: c.ink2, grid: { stroke: c.grid, width: 1 }, ticks: { show: false }, size: 48, font: FONT },
      ],
      series: [
        {},
        ...series.map((s) => ({
          label: s.label,
          stroke: s.color,
          width: 1.8,
          dash: s.dashed ? [6, 4] : undefined,
          points: { show: false },
          spanGaps: false,
        })),
      ],
      hooks: {
        draw: [
          (u) => {
            if (marks?.length) drawHMarks(u, marks);
            const t = timeRef.current;
            if (Number.isFinite(t)) drawVLine(u, t / 1000, c.accent);
          },
        ],
        ready: [
          (u) => {
            u.over.addEventListener("click", (e) => {
              const t = u.posToVal(e.offsetX, "x");
              if (Number.isFinite(t)) seek.current(t * 1000);
            });
          },
        ],
      },
    };
    const u = new uPlot(opts, [xs, ...yz] as unknown as uPlot.AlignedData, el);
    plot.current = u;
    const ro = new ResizeObserver(() => u.setSize({ width: el.clientWidth, height: h() }));
    ro.observe(el);
    return () => {
      ro.disconnect();
      u.destroy();
      plot.current = null;
    };
  }, [x, ys, series, marks, height, c]);

  return <div className={`chart ${height === undefined ? "fill" : ""}`} ref={host} />;
}
