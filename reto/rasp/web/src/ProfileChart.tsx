import { useEffect, useRef } from "react";
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import { drawHMarks, drawVLine, drawVMarks, type VMark } from "./chartMarks";
import { TDS_CRIT, TDS_WARN, type Profile } from "./readings";
import { useThemeColors } from "./theme";

interface Props {
  profile: Profile;
  position: number; // distancia actual de la boya (m)
  onPick: (distM: number) => void;
  leaks?: VMark[]; // una línea vertical por fuga, en su distancia
}

const FONT = "13px 'Barlow Semi Condensed'";

/**
 * Perfil de TDS a lo largo de la tubería: X = distancia recorrida (m), Y = TDS (ppm), con los
 * umbrales de 600 y 900 ppm y la posición actual de la boya. Clic = saltar al instante en que la
 * boya pasó por esa distancia. Las fugas se marcan con líneas verticales.
 */
export function ProfileChart({ profile, position, onPick, leaks }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const plot = useRef<uPlot | null>(null);
  const pick = useRef(onPick);
  const posRef = useRef(position);
  const leaksRef = useRef(leaks);
  const c = useThemeColors();

  useEffect(() => {
    pick.current = onPick;
    posRef.current = position;
    leaksRef.current = leaks;
    plot.current?.redraw(false);
  }, [onPick, position, leaks]);

  useEffect(() => {
    const el = host.current!;
    const h = () => Math.max(80, el.clientHeight);
    const marks = [
      { value: TDS_WARN, color: c.warn, label: `${TDS_WARN} ppm` },
      { value: TDS_CRIT, color: c.crit, label: `${TDS_CRIT} ppm` },
    ];
    const opts: uPlot.Options = {
      width: el.clientWidth || 600,
      height: h(),
      legend: { show: false },
      cursor: { drag: { x: false, y: false }, points: { show: false } },
      scales: {
        x: { time: false },
        // siempre se ven los dos umbrales, aunque el agua esté limpia
        y: { range: (_u, _min, max) => [0, Math.max(TDS_CRIT * 1.15, (Number.isFinite(max) ? max : 0) * 1.08)] },
      },
      axes: [
        {
          stroke: c.ink2,
          grid: { stroke: c.grid, width: 1 },
          ticks: { show: false },
          font: FONT,
          values: (_u, vals) => vals.map((v) => `${+v.toFixed(2)} m`),
        },
        { stroke: c.ink2, grid: { stroke: c.grid, width: 1 }, ticks: { show: false }, size: 52, font: FONT },
      ],
      series: [
        {},
        { label: "TDS promedio", stroke: c.series[0], width: 2.2, points: { show: profile.x.length < 40 } },
        { label: "TDS máximo", stroke: c.ink2, width: 1.2, dash: [4, 4], points: { show: false } },
      ],
      hooks: {
        draw: [
          (u) => {
            drawHMarks(u, marks);
            if (leaksRef.current?.length) drawVMarks(u, leaksRef.current);
            if (Number.isFinite(posRef.current)) drawVLine(u, posRef.current, c.accent);
          },
        ],
        ready: [
          (u) => {
            u.over.addEventListener("click", (e) => {
              const d = u.posToVal(e.offsetX, "x");
              if (Number.isFinite(d)) pick.current(d);
            });
          },
        ],
      },
    };
    const u = new uPlot(opts, [profile.x, profile.mean, profile.max] as unknown as uPlot.AlignedData, el);
    plot.current = u;
    const ro = new ResizeObserver(() => u.setSize({ width: el.clientWidth, height: h() }));
    ro.observe(el);
    return () => {
      ro.disconnect();
      u.destroy();
      plot.current = null;
    };
  }, [profile, c]);

  return <div className="chart fill" ref={host} />;
}
