// Reporte de inspección de una corrida (PI-2): resumen, fugas con foto, perfil de TDS por metro y CSV
// de la telemetría. Se arma en el navegador con lo que ya cargó la web (la corrida completa), así que
// funciona igual en la red del equipo y en la versión pública. Puro: sin React; se prueba en report.test.ts.
import { ORIGIN_LABEL, photoUrl, type Leak } from "./leaks";
import { tdsProfile } from "./readings";
import type { Session, Table } from "./session";

export interface RunSummary {
  run: string;
  t0: number; // ms
  t1: number; // ms
  samples: number;
  distanceM: number; // máxima distancia recorrida
  tdsMean: number;
  tdsMax: number;
  tdsMaxAtM: number; // metro donde se midió el TDS máximo
  lossesPct: number; // pérdidas promedio del enlace con la boya
  simulatedPct: number; // % de muestras con algún valor simulado
  leaks: Leak[]; // de la primera a la última
}

const finite = (v: number) => Number.isFinite(v);

export function summarize(run: string, session: Session, leaks: Leak[]): RunSummary {
  const tel = session.tables.telemetria;
  const dist = tel.num.get("distancia_m");
  const tds = tel.num.get("tds_ppm");
  const perd = tel.num.get("perdidas_pct");
  const sim = tel.num.get("simulado");
  let distanceM = NaN,
    sum = 0,
    n = 0,
    tdsMax = NaN,
    tdsMaxAtM = NaN,
    perdSum = 0,
    perdN = 0,
    simN = 0;
  for (let i = 0; i < tel.t.length; i++) {
    const d = dist ? dist[i] : NaN;
    if (finite(d) && !(d <= distanceM)) distanceM = d;
    const v = tds ? tds[i] : NaN;
    if (finite(v)) {
      sum += v;
      n++;
      if (!(v <= tdsMax)) {
        tdsMax = v;
        tdsMaxAtM = d;
      }
    }
    const p = perd ? perd[i] : NaN;
    if (finite(p)) {
      perdSum += p;
      perdN++;
    }
    if (sim && sim[i] > 0) simN++;
  }
  const t = tel.t;
  return {
    run,
    t0: t.length ? t[0] : session.t0,
    t1: t.length ? t[t.length - 1] : session.t1,
    samples: t.length,
    distanceM,
    tdsMean: n ? sum / n : NaN,
    tdsMax,
    tdsMaxAtM,
    lossesPct: perdN ? perdSum / perdN : NaN,
    simulatedPct: t.length ? (100 * simN) / t.length : 0,
    leaks: [...leaks].sort((a, b) => a.t - b.t),
  };
}

// ─── CSV ───

const CSV_COLUMNS = ["seq", "distancia_m", "velocidad_ms", "rumbo_deg", "tds_ppm", "alarma", "rssi_dbm", "perdidas_pct", "boya_ok", "simulado"];

function csvNum(v: number | undefined): string {
  return v === undefined || !finite(v) ? "" : String(Math.round(v * 1000) / 1000);
}

/** Telemetría de la corrida como CSV (hora en ISO UTC, una fila por muestra). */
export function telemetryCsv(tel: Table): string {
  const cols = CSV_COLUMNS.filter((c) => tel.num.has(c));
  const lines = [["hora_utc", ...cols].join(",")];
  for (let i = 0; i < tel.t.length; i++) {
    lines.push([new Date(tel.t[i]).toISOString(), ...cols.map((c) => csvNum(tel.num.get(c)?.[i]))].join(","));
  }
  return lines.join("\n") + "\n";
}

/** Fugas como CSV. */
export function leaksCsv(leaks: Leak[]): string {
  const lines = ["n,hora_utc,distancia_m,origen,tds_ppm,confianza,foto"];
  [...leaks]
    .sort((a, b) => a.t - b.t)
    .forEach((l, i) =>
      lines.push([i + 1, new Date(l.t).toISOString(), csvNum(l.distancia), l.origen, csvNum(l.tds), csvNum(l.confianza), l.foto].join(",")),
    );
  return lines.join("\n") + "\n";
}

// ─── HTML imprimible ───

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function fmt(v: number, digits: number, unit = ""): string {
  return finite(v) ? `${v.toFixed(digits)}${unit}` : "—";
}

function fmtDateTime(ms: number): string {
  return finite(ms) && ms > 0
    ? new Date(ms).toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short" })
    : "—";
}

function fmtDuration(ms: number): string {
  if (!finite(ms) || ms < 0) return "—";
  const s = Math.round(ms / 1000);
  const m = Math.floor(s / 60);
  return m ? `${m} min ${s % 60} s` : `${s} s`;
}

/** SVG del perfil de TDS (promedio y máximo por tramo) con las fugas marcadas. */
export function profileSvg(tel: Table, leaks: Leak[], width = 720, height = 220): string {
  const dist = tel.num.get("distancia_m");
  const tds = tel.num.get("tds_ppm");
  if (!dist || !tds) return "<p>Sin datos de TDS.</p>";
  const p = tdsProfile(dist, tds);
  if (p.x.length === 0) return "<p>Sin datos de TDS.</p>";
  const pad = { l: 46, r: 26, t: 20, b: 28 };
  const xMax = Math.max(p.x[p.x.length - 1] + p.bin / 2, ...leaks.map((l) => l.distancia), 1);
  let yMax = 0;
  for (const v of p.max) if (finite(v)) yMax = Math.max(yMax, v);
  yMax = Math.max(100, Math.ceil(yMax / 100) * 100);
  const X = (m: number) => pad.l + (m / xMax) * (width - pad.l - pad.r);
  const Y = (v: number) => height - pad.b - (v / yMax) * (height - pad.t - pad.b);
  const line = (ys: Float64Array) =>
    Array.from(p.x, (x, i) => (finite(ys[i]) ? `${X(x).toFixed(1)},${Y(ys[i]).toFixed(1)}` : "")).filter(Boolean).join(" ");
  const ticksY = [0, yMax / 2, yMax].map(
    (v) => `<text x="${pad.l - 6}" y="${Y(v) + 4}" text-anchor="end">${v}</text><line x1="${pad.l}" x2="${width - pad.r}" y1="${Y(v)}" y2="${Y(v)}" class="grid"/>`,
  );
  const stepM = xMax > 50 ? 10 : xMax > 20 ? 5 : xMax > 8 ? 2 : 1;
  const ticksX: string[] = [];
  for (let m = 0; m <= xMax + 1e-9; m += stepM) ticksX.push(`<text x="${X(m)}" y="${height - 8}" text-anchor="middle">${m}</text>`);
  const marks = leaks.map(
    (l, i) => `<line x1="${X(l.distancia)}" x2="${X(l.distancia)}" y1="${pad.t}" y2="${height - pad.b}" class="leak"/><text x="${X(l.distancia) + 3}" y="${pad.t - 6}" class="leak-n">#${i + 1}</text>`,
  );
  return `<svg viewBox="0 0 ${width} ${height}" width="100%" role="img" aria-label="Perfil de TDS a lo largo de la tubería">
${ticksY.join("")}${ticksX.join("")}
<polyline points="${line(p.max)}" class="max"/><polyline points="${line(p.mean)}" class="mean"/>${marks.join("")}
<text x="${width - 4}" y="${height - pad.b + 4}" text-anchor="end" class="axis">m</text><text x="${pad.l}" y="11" text-anchor="end" class="axis">ppm</text>
</svg>`;
}

const csvHref = (csv: string) => "data:text/csv;charset=utf-8," + encodeURIComponent(String.fromCharCode(0xfeff) + csv); // BOM: Excel lee los acentos

/** Página completa del reporte (se abre en otra pestaña y se imprime o guarda como PDF). */
export function reportHtml(s: RunSummary, tel: Table, baseUrl: string, withPhotos: boolean): string {
  const rows = s.leaks
    .map((l, i) => {
      const url = withPhotos ? photoUrl(l.foto) : null;
      const img = url ? `<img src="${esc(new URL(url, baseUrl).href)}" alt="Foto de la fuga ${i + 1}">` : `<span class="muted">sin foto</span>`;
      return `<tr><td>#${i + 1}</td><td>${fmt(l.distancia, 2, " m")}</td><td>${ORIGIN_LABEL[l.origen]}</td><td>${fmt(l.tds, 0, " ppm")}</td><td>${esc(new Date(l.t).toLocaleTimeString("es-MX"))}</td><td class="foto">${img}</td></tr>`;
    })
    .join("\n");
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><title>Reporte Ductobot · corrida ${esc(s.run)}</title>
<style>
body{font-family:"Open Sans",system-ui,sans-serif;color:#0b1b2b;margin:24px auto;max-width:800px;padding:0 16px}
h1{font-size:22px;margin:0}h2{font-size:16px;margin:24px 0 8px;color:#0092D4}
.sub{color:#555;margin:2px 0 16px}.muted{color:#777}
.kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}.kpi{border:1px solid #d0d7de;border-radius:8px;padding:8px}
.kpi b{display:block;font-size:20px}.kpi span{font-size:12px;color:#555}
table{border-collapse:collapse;width:100%;font-size:13px}th,td{border-bottom:1px solid #d0d7de;padding:6px;text-align:left;vertical-align:top}
td.foto img{width:220px;border-radius:4px}
svg text{font-size:11px;fill:#555}svg .grid{stroke:#e5e9ee}svg .mean{fill:none;stroke:#0092D4;stroke-width:2}
svg .max{fill:none;stroke:#99DDF8;stroke-width:1.5}svg .leak{stroke:#D9480F;stroke-dasharray:4 3}svg .leak-n{fill:#D9480F;font-weight:bold}
.nota{font-size:12px;color:#555}.acciones{margin:16px 0}button{font:inherit;padding:6px 14px}
@media print{.acciones{display:none}body{margin:0}}
@media (max-width:600px){.kpis{grid-template-columns:repeat(2,1fr)}td.foto img{width:120px}}
</style></head><body>
<div class="acciones"><button onclick="print()">Imprimir / guardar como PDF</button> · <a download="ductobot-${esc(s.run)}-telemetria.csv" href="${csvHref(telemetryCsv(tel))}">Telemetría (CSV)</a> · <a download="ductobot-${esc(s.run)}-fugas.csv" href="${csvHref(leaksCsv(s.leaks))}">Fugas (CSV)</a></div>
<h1>DUCTO-BOT · Reporte de inspección</h1>
<p class="sub">Corrida <b>${esc(s.run)}</b> · ${esc(fmtDateTime(s.t0))} · ${esc(fmtDuration(s.t1 - s.t0))}</p>
<div class="kpis">
<div class="kpi"><b>${fmt(s.distanceM, 1, " m")}</b><span>recorridos</span></div>
<div class="kpi"><b>${s.leaks.length}</b><span>${s.leaks.length === 1 ? "fuga" : "fugas"}</span></div>
<div class="kpi"><b>${fmt(s.tdsMean, 0, " ppm")}</b><span>TDS promedio</span></div>
<div class="kpi"><b>${fmt(s.tdsMax, 0, " ppm")}</b><span>TDS máximo${finite(s.tdsMaxAtM) ? ` (a ${s.tdsMaxAtM.toFixed(1)} m)` : ""}</span></div>
</div>
<h2>Perfil de TDS a lo largo de la tubería</h2>
${profileSvg(tel, s.leaks)}
<p class="nota">Línea azul: TDS promedio por tramo; celeste: máximo. Las líneas naranjas son las fugas.</p>
<h2>Fugas</h2>
${s.leaks.length ? `<table><thead><tr><th>#</th><th>Metro</th><th>Origen</th><th>TDS</th><th>Hora</th><th>Foto</th></tr></thead><tbody>\n${rows}\n</tbody></table>` : `<p>No se registraron fugas en esta corrida.</p>`}
<h2>Datos</h2>
<p class="nota">${s.samples} muestras de la boya · pérdidas del enlace ${fmt(s.lossesPct, 1, " %")}${s.simulatedPct > 0 ? ` · <b>${s.simulatedPct.toFixed(0)} % de las muestras con algún valor simulado</b> (sensor desconectado)` : ""}. Generado el ${esc(fmtDateTime(Date.now()))}</p>
</body></html>`;
}
