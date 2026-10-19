// Tipos de panel del tablero de Ductobot. Cada uno lee la sesión en el instante mostrado (ctx.now)
// con las funciones puras de readings.ts. Video, Tubería y Fugas viven en leakPanels.tsx.
import { useMemo, useState, type ReactNode } from "react";
import { Chart, type SeriesSpec } from "./Chart";
import type { HMark } from "./chartMarks";
import type { PanelSpec } from "./dashboard";
import { fieldInfo, fmt, fmtAge, fmtClock, fmtField } from "./fields";
import { LeaksPanel, PipePanel, VideoPanel } from "./leakPanels";
import { ProfileChart } from "./ProfileChart";
import {
  activeAlerts,
  ageS,
  cardinal,
  lastSampleAt,
  levelFor,
  normDeg,
  read,
  recentEvents,
  split,
  STALE_S,
  TDS_CRIT,
  TDS_WARN,
  tdsLevel,
  tdsProfile,
  TEMP_CRIT,
  TEMP_WARN,
  tempLevel,
  timeAtDistance,
  type Level,
  type PanelCtx,
} from "./readings";
import { hasField, indexAt, MEAS_LABEL, type Session } from "./session";
import { useThemeColors, type ThemeColors } from "./theme";

const LEVEL_TEXT: Record<Level, string> = { ok: "OK", warn: "Aviso", crit: "Crítico" };

export function PanelBody({
  spec,
  ctx,
  onChange,
}: {
  spec: PanelSpec;
  ctx: PanelCtx;
  onChange: (patch: Partial<PanelSpec>) => void;
}) {
  switch (spec.kind) {
    case "compass":
      return <CompassPanel ctx={ctx} />;
    case "stat":
      return <StatPanel ctx={ctx} spec={spec} onChange={onChange} />;
    case "tds":
      return <TdsPanel ctx={ctx} />;
    case "profile":
      return <ProfilePanel ctx={ctx} />;
    case "chart":
      return <ChartPanel ctx={ctx} keys={spec.keys ?? []} onKeys={(keys) => onChange({ keys })} />;
    case "pi":
      return <PiPanel ctx={ctx} />;
    case "link":
      return <LinkPanel ctx={ctx} />;
    case "alerts":
      return <AlertsPanel ctx={ctx} />;
    case "events":
      return <EventsPanel ctx={ctx} />;
    case "video":
      return <VideoPanel ctx={ctx} />;
    case "pipe":
      return <PipePanel ctx={ctx} />;
    case "leaks":
      return <LeaksPanel ctx={ctx} />;
  }
}

// ─── piezas comunes ──────────────────────────────────────────────────────────

function NoData({ small = false, children = "sin datos" }: { small?: boolean; children?: ReactNode }) {
  return <span className={`nosensor ${small ? "small" : ""}`}>{children}</span>;
}

function Pill({ level, children }: { level: Level | null; children: ReactNode }) {
  return <span className={`pill pill-${level ?? "none"}`}>{children}</span>;
}

// ─── brújula ─────────────────────────────────────────────────────────────────

const ROSE = ["N", "NE", "E", "SE", "S", "SO", "O", "NO"];

function CompassPanel({ ctx }: { ctx: PanelCtx }) {
  const r = read(ctx, "telemetria:rumbo_deg");
  const deg = r.value;
  const ok = Number.isFinite(deg);
  return (
    <div className="compass">
      <svg viewBox="-60 -60 120 120" role="img" aria-label={ok ? `Rumbo ${fmt(normDeg(deg), 0)} grados ${cardinal(deg)}` : "Rumbo sin datos"}>
        <circle className="rose-ring" r="54" />
        {Array.from({ length: 72 }, (_, i) => {
          const major = i % 9 === 0;
          const mid = i % 3 === 0;
          const a = (i * 5 * Math.PI) / 180;
          const r1 = major ? 44 : mid ? 48 : 50.5;
          return (
            <line
              key={i}
              className={`rose-tick ${major ? "major" : ""}`}
              x1={Math.sin(a) * r1}
              y1={-Math.cos(a) * r1}
              x2={Math.sin(a) * 54}
              y2={-Math.cos(a) * 54}
            />
          );
        })}
        {ROSE.map((c, i) => {
          const a = (i * 45 * Math.PI) / 180;
          const rr = i % 2 === 0 ? 36 : 37;
          return (
            <text
              key={c}
              className={`rose-label ${i % 2 ? "minor" : ""} ${c === "N" ? "north" : ""}`}
              x={Math.sin(a) * rr}
              y={-Math.cos(a) * rr}
              dominantBaseline="central"
            >
              {c}
            </text>
          );
        })}
        {ok && (
          <g className="needle" transform={`rotate(${normDeg(deg)})`}>
            <polygon className="needle-head" points="0,-30 5,0 -5,0" />
            <polygon className="needle-tail" points="0,30 5,0 -5,0" />
          </g>
        )}
        <circle className="needle-hub" r="3.5" />
      </svg>
      <p className="compass-read">
        {ok ? (
          <>
            <span className="num">{fmt(normDeg(deg), 0)}°</span> <span className="compass-card">{cardinal(deg)}</span>
          </>
        ) : (
          <NoData />
        )}
      </p>
    </div>
  );
}

// ─── número ──────────────────────────────────────────────────────────────────

function KeyPicker({ value, options, onPick }: { value: string; options: string[]; onPick: (k: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="key-picker">
      <button className="stat-key" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        {fieldInfo(value).label}
      </button>
      {open && (
        <select
          className="stat-select"
          value={value}
          aria-label="Campo"
          onChange={(e) => {
            onPick(e.target.value);
            setOpen(false);
          }}
        >
          {!options.includes(value) && <option value={value}>{fieldInfo(value).label}</option>}
          {options.map((k) => (
            <option key={k} value={k}>
              {fieldInfo(k).label}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}

function StatPanel({
  ctx,
  spec,
  onChange,
}: {
  ctx: PanelCtx;
  spec: PanelSpec;
  onChange: (patch: Partial<PanelSpec>) => void;
}) {
  const key = spec.key ?? "telemetria:distancia_m";
  const info = fieldInfo(key);
  const r = read(ctx, key);
  const lv = levelFor(key, r.value);
  const options = ctx.fields.flatMap((g) => g.fields.map((f) => `${g.meas}:${f}`));
  return (
    <div className="stat">
      <p className="stat-value">
        {r.present ? (
          <>
            <span className={`num lv-${lv ?? "none"}`}>{fmtField(key, r.value)}</span>
            <span className="unit">{info.unit}</span>
          </>
        ) : (
          <NoData />
        )}
      </p>
      <KeyPicker value={key} options={options} onPick={(k) => onChange({ key: k })} />
    </div>
  );
}

// ─── TDS ─────────────────────────────────────────────────────────────────────

const TDS_BAR_MAX = 1200;
const TDS_TEXT: Record<Level, string> = { ok: "Agua normal", warn: "Aviso", crit: "TDS alto" };

function TdsPanel({ ctx }: { ctx: PanelCtx }) {
  const r = read(ctx, "telemetria:tds_ppm");
  const lv = tdsLevel(r.value);
  const pct = (v: number) => `${Math.min(100, Math.max(0, (v / TDS_BAR_MAX) * 100))}%`;
  return (
    <div className="tds">
      <div className="tds-head">
        <p className="stat-value">
          {r.present ? (
            <>
              <span className={`num big lv-${lv ?? "none"}`}>{fmt(r.value, 0)}</span>
              <span className="unit">ppm</span>
            </>
          ) : (
            <NoData />
          )}
        </p>
        {lv && <Pill level={lv}>{TDS_TEXT[lv]}</Pill>}
      </div>
      <div className="bar" aria-hidden="true">
        <div className={`bar-fill lv-bg-${lv ?? "none"}`} style={{ width: Number.isFinite(r.value) ? pct(r.value) : 0 }} />
        <span className="bar-mark" style={{ left: pct(TDS_WARN) }} />
        <span className="bar-mark" style={{ left: pct(TDS_CRIT) }} />
      </div>
      <p className="hint">
        Verde &lt; {TDS_WARN} · ámbar {TDS_WARN}–{TDS_CRIT} · rojo &gt; {TDS_CRIT} ppm
      </p>
    </div>
  );
}

// ─── perfil de TDS ───────────────────────────────────────────────────────────

function ProfilePanel({ ctx }: { ctx: PanelCtx }) {
  const c = useThemeColors();
  const tb = ctx.session.tables.telemetria;
  const leakMarks = useMemo(
    () => ctx.leaks.map((l) => ({ x: l.distancia, color: c.leak[l.origen], selected: l.t === ctx.leak })),
    [ctx.leaks, ctx.leak, c],
  );
  const profile = useMemo(() => {
    const dist = tb.num.get("distancia_m");
    const tds = tb.num.get("tds_ppm");
    return dist && tds ? tdsProfile(dist, tds) : null;
  }, [tb]);
  const pos = read(ctx, "telemetria:distancia_m").value;
  const seek = ctx.seek;
  const onPick = useMemo(
    () => (d: number) => {
      const dist = tb.num.get("distancia_m");
      if (!dist) return;
      const t = timeAtDistance(tb.t, dist, d);
      if (Number.isFinite(t)) seek(t);
    },
    [tb, seek],
  );
  if (!profile || profile.x.length === 0)
    return <p className="muted pad">Sin datos de distancia y TDS en esta corrida todavía.</p>;
  let iMax = 0;
  for (let i = 1; i < profile.max.length; i++) if (profile.max[i] > profile.max[iMax]) iMax = i;
  const peak = profile.max[iMax];
  return (
    <div className="chart-body">
      <div className="chart-head">
        <ul className="legend-inline">
          <li>
            <span className="chip-line" style={{ borderColor: "var(--series-1)" }} /> Promedio por tramo de {fmt(profile.bin, 2)} m
          </li>
          <li>
            <span className="chip-line dashed" style={{ borderColor: "var(--ink-2)" }} /> Máximo
          </li>
          {ctx.leaks.length > 0 && (
            <li>
              <span className="chip-line dashed" style={{ borderColor: "var(--leak-camara)" }} /> {ctx.leaks.length}{" "}
              {ctx.leaks.length === 1 ? "fuga" : "fugas"}
            </li>
          )}
        </ul>
        <p className="small">
          Pico <span className={`lv-${tdsLevel(peak) ?? "none"}`}>{fmt(peak, 0)} ppm</span> a {fmt(profile.x[iMax], 1)} m
        </p>
      </div>
      <ProfileChart profile={profile} position={pos} onPick={onPick} leaks={leakMarks} />
    </div>
  );
}

// ─── gráfica libre ───────────────────────────────────────────────────────────

/** Alinea las series a la base de tiempo de la primera presente (muestra anterior más cercana). */
function seriesData(session: Session, keys: string[], colors: string[]) {
  const present = keys.filter((k) => {
    const [m, f] = split(k);
    return session.tables[m] && hasField(session.tables[m], f);
  });
  if (present.length === 0) return null;
  const base = session.tables[split(present[0])[0]];
  const ys = present.map((k) => {
    const [m, f] = split(k);
    const td = session.tables[m];
    const a = td.num.get(f)!;
    if (td === base) return a;
    const out = new Float64Array(base.t.length);
    for (let i = 0; i < base.t.length; i++) out[i] = base.t[i] < td.t[0] ? NaN : a[indexAt(td.t, base.t[i])];
    return out;
  });
  const series: SeriesSpec[] = present.map((k) => ({
    key: k,
    label: fieldInfo(k).label,
    color: colors[keys.indexOf(k) % colors.length],
  }));
  return { x: base.t, ys, series };
}

/** Umbrales que se dibujan si la gráfica tiene una sola serie con umbral conocido. */
function marksFor(keys: string[], c: ThemeColors): HMark[] | undefined {
  if (keys.length !== 1) return undefined;
  if (keys[0] === "telemetria:tds_ppm")
    return [
      { value: TDS_WARN, color: c.warn, label: `${TDS_WARN}` },
      { value: TDS_CRIT, color: c.crit, label: `${TDS_CRIT}` },
    ];
  if (keys[0] === "estado_pi:temp_cpu")
    return [
      { value: TEMP_WARN, color: c.warn, label: `${TEMP_WARN} °C` },
      { value: TEMP_CRIT, color: c.crit, label: `${TEMP_CRIT} °C` },
    ];
  return undefined;
}

function ChartPanel({ ctx, keys, onKeys }: { ctx: PanelCtx; keys: string[]; onKeys: (keys: string[]) => void }) {
  const c = useThemeColors();
  const [picking, setPicking] = useState(false);
  const toggle = (k: string) => onKeys(keys.includes(k) ? keys.filter((x) => x !== k) : [...keys, k]);
  const data = useMemo(() => seriesData(ctx.session, keys, c.series), [ctx.session, keys, c]);
  const keysKey = keys.join(",");
  const marks = useMemo(() => marksFor(keysKey.split(","), c), [keysKey, c]);
  const missing = keys.filter((k) => !data?.series.some((s) => s.key === k));

  return (
    <div className="chart-body">
      <div className="chart-head">
        <ul className="chips" aria-label="Series">
          {keys.map((k, i) => (
            <li key={k} className={`chip ${missing.includes(k) ? "missing" : ""}`}>
              <span className="chip-line" style={{ borderColor: c.series[i % c.series.length] }} />
              {fieldInfo(k).label}
              {fieldInfo(k).unit && <span className="chip-note">{fieldInfo(k).unit}</span>}
              {missing.includes(k) && <span className="chip-note">sin datos</span>}
              <button className="chip-x" aria-label={`Quitar ${fieldInfo(k).label}`} onClick={() => toggle(k)}>
                ×
              </button>
            </li>
          ))}
        </ul>
        <button className="btn small" aria-expanded={picking} onClick={() => setPicking((p) => !p)}>
          {picking ? "Listo" : "Series"}
        </button>
      </div>
      {picking && (
        <div className="picker">
          {ctx.fields.length === 0 && <p className="muted small">Todavía no hay campos con datos.</p>}
          {ctx.fields.map((g) => (
            <fieldset key={g.meas}>
              <legend>{MEAS_LABEL[g.meas]}</legend>
              {g.fields.map((f) => {
                const k = `${g.meas}:${f}`;
                return (
                  <label key={k}>
                    <input type="checkbox" checked={keys.includes(k)} onChange={() => toggle(k)} /> {fieldInfo(k).label}
                  </label>
                );
              })}
            </fieldset>
          ))}
        </div>
      )}
      {data ? (
        <Chart x={data.x} ys={data.ys} series={data.series} time={ctx.now} onSeek={ctx.seek} marks={marks} />
      ) : (
        <p className="muted pad">{keys.length ? "Sin datos todavía para estas series." : "Elige al menos una serie."}</p>
      )}
    </div>
  );
}

// ─── Raspberry Pi ────────────────────────────────────────────────────────────

const PI_FLAGS: [string, string][] = [
  ["gopro", "GoPro"],
  ["coral", "Coral"],
  ["internet", "Internet"],
  ["tailscale", "Tailscale"],
];

function PiPanel({ ctx }: { ctx: PanelCtx }) {
  if (ctx.session.tables.estado_pi.t.length === 0)
    return <p className="muted pad">Sin datos de la Raspberry Pi en esta corrida.</p>;
  const temp = read(ctx, "estado_pi:temp_cpu");
  const fps = read(ctx, "estado_pi:fps_inferencia");
  const det = read(ctx, "estado_pi:detecciones");
  const lvT = tempLevel(temp.value);
  return (
    <div className="pi">
      <ul className="pi-flags">
        {PI_FLAGS.map(([f, label]) => {
          const v = read(ctx, `estado_pi:${f}`).value;
          const lv: Level | null = Number.isFinite(v) ? (v >= 1 ? "ok" : "crit") : null;
          return (
            <li key={f}>
              <Pill level={lv}>
                {label} {lv === "ok" ? "✓" : lv === "crit" ? "✗" : "?"}
              </Pill>
            </li>
          );
        })}
      </ul>
      <dl className="readouts">
        <div className="readout left">
          <dt>Temp. CPU</dt>
          <dd>
            <span className={`num lv-${lvT ?? "none"}`}>{fmt(temp.value, 1)}</span>
            <span className="unit">°C</span>
          </dd>
        </div>
        <div className="readout">
          <dt>FPS inferencia</dt>
          <dd>
            <span className="num">{fmt(fps.value, 1)}</span>
            <span className="unit">fps</span>
          </dd>
        </div>
        <div className="readout full">
          <dt>Detecciones</dt>
          <dd>
            <span className="num">{fmt(det.value, 0)}</span>
          </dd>
        </div>
      </dl>
    </div>
  );
}

// ─── enlace ──────────────────────────────────────────────────────────────────

function LinkPanel({ ctx }: { ctx: PanelCtx }) {
  const boya = read(ctx, "telemetria:boya_ok");
  const rssi = read(ctx, "telemetria:rssi_dbm");
  const perd = read(ctx, "telemetria:perdidas_pct");
  const boyaLv: Level | null = Number.isFinite(boya.value) ? (boya.value >= 1 ? "ok" : "crit") : null;
  const age = ageS(ctx, "telemetria");
  const ageLv: Level | null = ctx.polling && Number.isFinite(age) ? (age > STALE_S ? "crit" : "ok") : null;
  const lastT = lastSampleAt(ctx.session, "telemetria", ctx.now);
  return (
    <table className="perf">
      <tbody>
        <tr>
          <th scope="row">Boya</th>
          <td className="right" colSpan={2}>
            {boyaLv ? <Pill level={boyaLv}>{boyaLv === "ok" ? "Con señal" : "Sin señal"}</Pill> : <NoData small />}
          </td>
        </tr>
        <tr>
          <th scope="row">RSSI</th>
          <td className="num">{fmt(rssi.value, 0)}</td>
          <td className="unit">dBm</td>
        </tr>
        <tr>
          <th scope="row">Pérdidas</th>
          <td className="num">{fmt(perd.value, 1)}</td>
          <td className="unit">%</td>
        </tr>
        <tr>
          <th scope="row">Último dato</th>
          {ctx.polling ? (
            <td className={`num age lv-${ageLv ?? "none"}`} colSpan={2}>
              {fmtAge(age)}
            </td>
          ) : (
            <td className="num age" colSpan={2}>
              {fmtClock(lastT)}
            </td>
          )}
        </tr>
      </tbody>
    </table>
  );
}

// ─── alertas ─────────────────────────────────────────────────────────────────

function AlertsPanel({ ctx }: { ctx: PanelCtx }) {
  const alerts = activeAlerts(ctx);
  const empty = ctx.session.tables.telemetria.t.length === 0 && ctx.session.tables.estado_pi.t.length === 0;
  if (alerts.length === 0)
    return (
      <div className="alerts-ok">
        {empty ? <NoData /> : <Pill level="ok">Sin alertas</Pill>}
        <p className="hint">Mismos umbrales que Grafana: TDS {TDS_WARN} / {TDS_CRIT} ppm, CPU {TEMP_WARN} / {TEMP_CRIT} °C.</p>
      </div>
    );
  return (
    <ul className="alerts" aria-live="polite">
      {alerts.map((a) => (
        <li key={a.id} className={`alert alert-${a.level}`}>
          <Pill level={a.level}>{LEVEL_TEXT[a.level]}</Pill>
          <span className="alert-text">{a.text}</span>
          <span className="alert-val num">{a.value}</span>
        </li>
      ))}
    </ul>
  );
}

// ─── eventos ─────────────────────────────────────────────────────────────────

function EventsPanel({ ctx }: { ctx: PanelCtx }) {
  const events = recentEvents(ctx.session, ctx.now);
  if (events.length === 0) return <p className="muted pad">Sin botones presionados en esta corrida.</p>;
  return (
    <table className="perf events">
      <thead>
        <tr>
          <th scope="col">Hora</th>
          <th scope="col">Botón</th>
          <th scope="col" className="right">
            Estado
          </th>
        </tr>
      </thead>
      <tbody>
        {events.map((e) => (
          <tr key={`${e.t}-${e.boton}`}>
            <td className="dim">{fmtClock(e.t)}</td>
            <td className="ev-name">{e.boton}</td>
            <td className="right">
              {Number.isFinite(e.activo) ? (
                <Pill level={e.activo >= 1 ? "ok" : null}>{e.activo >= 1 ? "Activo" : "Inactivo"}</Pill>
              ) : (
                "–"
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
