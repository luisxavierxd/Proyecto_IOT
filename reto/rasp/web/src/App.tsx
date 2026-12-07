import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import "./App.css";
import { DashboardView } from "./DashboardView";
import { Feed, type FeedStatus } from "./feed";
import { fmtClock } from "./fields";
import { query } from "./influx";
import { leaksFrom, newestLeak } from "./leaks";
import { buildFlux, grafanaBase, grafanaLink, runsFlux, runsFromRows, type RunInfo } from "./queries";
import type { PanelCtx } from "./readings";
import { reportHtml, summarize } from "./report";
import { emptySession, numericFields, type Session } from "./session";
import { setTheme, THEME_LABEL, useTheme, type ThemeName } from "./theme";

interface SiteConfig {
  org: string;
  bucket: string;
  grafanaUrl: string;
  /** true en la versión pública (Cloudflare): solo lectura y sin Grafana. Lo decide Caddy. */
  readOnly: boolean;
  /** true en la demo (npm run demo y GitHub Pages): datos simulados, sin Grafana. */
  demo: boolean;
}

/** Si no hay config.json (p. ej. vite preview), se intenta con los valores de .env.example. */
const FALLBACK: SiteConfig = { org: "ductobot", bucket: "ductobot", grafanaUrl: "", readOnly: false, demo: false };
const RUN_KEY = "ductobot.corrida";
const RUNS_REFRESH_MS = 10_000;
/** Valor del selector que sigue siempre a la corrida más reciente. */
const LATEST = "";

function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function writeStored(key: string, v: string) {
  try {
    localStorage.setItem(key, v);
  } catch {
    /* sin almacenamiento */
  }
}

function fmtRunDate(ms: number): string {
  return Number.isFinite(ms) ? new Date(ms).toLocaleString("es-MX", { dateStyle: "short", timeStyle: "short" }) : "";
}

export default function App() {
  const [config, setConfig] = useState<SiteConfig | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);
  const [runs, setRuns] = useState<RunInfo[] | null>(null);
  const [runsError, setRunsError] = useState<string | null>(null);
  const [runId, setRunId] = useState<string>(
    () => new URLSearchParams(location.search).get("corrida") ?? readStored(RUN_KEY) ?? LATEST,
  );
  const [session, setSession] = useState<Session>(emptySession);
  const [status, setStatus] = useState<FeedStatus>({
    state: "loading",
    polling: false,
    lastData: NaN,
    lastOk: NaN,
    seen: { telemetria: NaN, estado_pi: NaN, eventos: NaN, fugas: NaN },
  });
  const [follow, setFollow] = useState(true);
  const [cursor, setCursor] = useState(NaN);
  const [wallNow, setWallNow] = useState(() => Date.now());
  const [leak, setLeak] = useState(NaN); // fuga seleccionada (su _time)
  const feed = useRef<Feed | null>(null);

  // configuración (org, bucket, URL de Grafana) que entrega el proxy (Caddy o Vite)
  useEffect(() => {
    fetch("./config.json", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((c: Partial<SiteConfig>) =>
        setConfig({
          org: c.org || FALLBACK.org,
          bucket: c.bucket || FALLBACK.bucket,
          grafanaUrl: c.grafanaUrl ?? "",
          readOnly: c.readOnly === true,
          demo: c.demo === true,
        }),
      )
      .catch((e) => {
        setConfigError(e instanceof Error ? e.message : String(e));
        setConfig(FALLBACK);
      });
  }, []);

  // lista de corridas, refrescada cada 10 s para que aparezcan las nuevas
  const loadRuns = useCallback(async () => {
    if (!config) return;
    try {
      const opts = { org: config.org };
      const [first, last] = await Promise.all([
        query(runsFlux(config.bucket, "first"), opts),
        query(runsFlux(config.bucket, "last"), opts),
      ]);
      setRuns(runsFromRows(first, last));
      setRunsError(null);
    } catch (e) {
      setRunsError(e instanceof Error ? e.message : String(e));
    }
  }, [config]);
  useEffect(() => {
    // primera consulta en cuanto se pueda; luego cada RUNS_REFRESH_MS
    const first = setTimeout(() => void loadRuns(), 0);
    const h = setInterval(() => void loadRuns(), RUNS_REFRESH_MS);
    return () => {
      clearTimeout(first);
      clearInterval(h);
    };
  }, [loadRuns]);

  useEffect(() => {
    const h = setInterval(() => setWallNow(Date.now()), 500);
    return () => clearInterval(h);
  }, []);

  const run = (runId !== LATEST && runs?.find((r) => r.run === runId)) || runs?.[0] || null;

  // la Feed vive mientras haya configuración
  useEffect(() => {
    if (!config) return;
    const f = new Feed({
      fetch: (spec) => query(buildFlux(config.bucket, spec), { org: config.org }),
      onUpdate: (s, st) => {
        setSession(s);
        setStatus(st);
      },
    });
    feed.current = f;
    return () => {
      f.stop();
      feed.current = null;
    };
  }, [config]);

  // reiniciar al cambiar de corrida (no cuando solo se refresca la lista)
  const runKey = run?.run ?? "";
  const runRef = useRef(run);
  useEffect(() => {
    runRef.current = run;
  });
  useEffect(() => {
    const r = runRef.current;
    if (!feed.current || !r) return;
    feed.current.start(r);
    setFollow(true);
    setCursor(NaN);
    setLeak(NaN);
  }, [runKey, config]);

  const pickRun = (id: string) => {
    setRunId(id);
    writeStored(RUN_KEY, id);
  };

  const polling = status.polling;
  const liveFollow = polling && follow;
  const latest = Number.isFinite(status.lastData) ? status.lastData : session.t1;
  const now = liveFollow || !Number.isFinite(cursor) ? latest : cursor;

  const seek = useCallback((t: number) => {
    setCursor(t);
    setFollow(false);
  }, []);

  const fields = useMemo(() => numericFields(session), [session]);
  const fugas = session.tables.fugas;
  const leaks = useMemo(() => leaksFrom(fugas, now), [fugas, now]);
  // clic en la fuga ya elegida = quitar la selección
  const pickLeak = useCallback((t: number) => setLeak((cur) => (cur === t ? NaN : t)), []);
  const readOnly = config?.readOnly ?? false;
  const demo = config?.demo ?? false;
  const ctx: PanelCtx = useMemo(
    () => ({ session, now, seek, live: liveFollow, polling, wallNow, seen: status.seen, fields, leaks, leak, pickLeak, readOnly, demo }),
    [session, now, seek, liveFollow, polling, wallNow, status.seen, fields, leaks, leak, pickLeak, readOnly, demo],
  );
  const freshLeak = newestLeak(leaks, now);

  // Reporte de la corrida completa (no solo hasta el cursor), en otra pestaña para imprimir o guardar como PDF
  const openReport = () => {
    if (!run) return;
    const html = reportHtml(summarize(run.run, session, leaksFrom(fugas)), session.tables.telemetria, location.href, true);
    const url = URL.createObjectURL(new Blob([html], { type: "text/html" }));
    window.open(url, "_blank");
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };

  const grafana = config && !readOnly && !config.demo
    ? grafanaLink(
        grafanaBase(config.grafanaUrl, location),
        session.t0 || wallNow - 15 * 60_000,
        session.t1 || wallNow,
        polling,
      )
    : null;

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <Logo />
          <div className="brand-title">
            <h1>DUCTO-BOT</h1>
            <p className="sub">
              Inspección de tuberías
              {run && (
                <>
                  {" · corrida "}
                  <code>{run.run}</code>
                </>
              )}
            </p>
          </div>
        </div>
        <div className="top-actions">
          {config?.demo && (
            <span className="pill pill-warn" title="Datos inventados en el navegador: no hay una Pi ni una boya conectadas">
              DEMO · datos simulados
            </span>
          )}
          {run && (
            <span
              className={`leak-kpi ${leaks.length ? "has" : ""} ${freshLeak ? "fresh" : ""}`}
              title={freshLeak ? `Fuga nueva a ${freshLeak.distancia.toFixed(1)} m` : "Fugas registradas en esta corrida"}
            >
              <span className="num">{leaks.length}</span> {leaks.length === 1 ? "fuga" : "fugas"}
            </span>
          )}
          {run && (
            <button className="btn" onClick={openReport} title="Reporte de la corrida: resumen, fugas con foto, perfil de TDS y CSV">
              Reporte
            </button>
          )}
          <StatusPill
            status={
              run
                ? status
                : runsError
                  ? { ...status, state: "offline", error: runsError }
                  : runs
                    ? { ...status, state: "stale" }
                    : status
            }
            wallNow={wallNow}
          />
          {grafana && (
            <a className="btn" href={grafana} target="_blank" rel="noreferrer">
              Abrir en Grafana
            </a>
          )}
          <ThemeSwitch />
        </div>
        <div className="checker" aria-hidden="true" />
        <section className="session-bar" aria-label="Corrida">
          <label>
            Corrida
            <select value={runId === LATEST || !run ? LATEST : run.run} onChange={(e) => pickRun(e.target.value)}>
              <option value={LATEST}>
                {runs === null ? (runsError ? "Sin conexión" : "Cargando…") : runs.length === 0 ? "Sin corridas" : `Última (${runs[0].run})`}
              </option>
              {(runs ?? []).map((r) => (
                <option key={r.run} value={r.run}>
                  {r.run} — {fmtRunDate(r.last)}
                </option>
              ))}
            </select>
          </label>
          {run && (
            <p className="run-info muted small">
              {fmtClock(run.first)} – {polling ? "ahora" : fmtClock(run.last)}
            </p>
          )}
          <button className="btn small" onClick={() => void loadRuns()}>
            Actualizar lista
          </button>
        </section>
      </header>

      {configError && (
        <p className="error banner" role="alert">
          No se pudo leer <code>config.json</code> ({configError}); se usa org y bucket <code>ductobot</code>. Abre la
          página desde el contenedor web (<code>http://&lt;pi&gt;:8088</code>) o desde <code>npm run dev</code>.
        </p>
      )}
      {runs && runs.length === 0 && (
        <p className="muted banner-info">
          No hay corridas en <code>{config?.bucket}</code> en los últimos 30 días. Arranca el receptor (
          <code>sudo systemctl start ductobot-receptor</code>) o pruébalo con <code>receptor.py --simular</code>.
        </p>
      )}

      {run && (
        <Timeline
          t0={session.t0}
          t1={Math.max(session.t1, latest || 0)}
          now={now}
          live={polling}
          follow={liveFollow}
          onFollow={() => setFollow(true)}
          onSeek={seek}
          downsampledMs={status.downsampledMs}
        />
      )}

      <DashboardView ctx={ctx} />

      <footer className="foot muted">
        Lee InfluxDB (bucket <code>{config?.bucket ?? "ductobot"}</code>) a través del proxy; el token nunca llega al
        navegador. Grafana sigue siendo la herramienta de análisis a fondo.
      </footer>
    </div>
  );
}

/** Logo: sección de tubería con la boya (sin archivos de imagen). */
function Logo() {
  return <img className="logo" src="./ducto-bot-icon.png" alt="Logo de Ducto-Bot" />;
}

function StatusPill({ status, wallNow }: { status: FeedStatus; wallNow: number }) {
  const seen = Math.max(status.seen.telemetria || -Infinity, status.seen.estado_pi || -Infinity);
  const age = Number.isFinite(seen) ? Math.max(0, Math.round((wallNow - seen) / 1000)) : NaN;
  const text =
    status.state === "live"
      ? "En vivo"
      : status.state === "stale"
        ? Number.isFinite(age)
          ? `Sin datos hace ${age < 120 ? `${age} s` : `${Math.round(age / 60)} min`}`
          : "Esperando datos"
        : status.state === "offline"
          ? "Sin conexión"
          : status.state === "review"
            ? "Revisión"
            : "Cargando…";
  return (
    <span className={`live-pill live-${status.state}`} title={status.error ?? ""} role="status">
      {text}
    </span>
  );
}

/** Selector de tema: "Pits" (oscuro) o "Día" (claro); se recuerda en localStorage. */
function ThemeSwitch() {
  const theme = useTheme();
  return (
    <div className="theme-switch" role="group" aria-label="Tema">
      {(["dark", "light"] as ThemeName[]).map((t) => (
        <button key={t} className={`rate ${theme === t ? "on" : ""}`} aria-pressed={theme === t} onClick={() => setTheme(t)}>
          {THEME_LABEL[t]}
        </button>
      ))}
    </div>
  );
}

function Timeline({
  t0,
  t1,
  now,
  live,
  follow,
  onFollow,
  onSeek,
  downsampledMs,
}: {
  t0: number;
  t1: number;
  now: number;
  live: boolean;
  follow: boolean;
  onFollow: () => void;
  onSeek: (t: number) => void;
  downsampledMs?: number;
}) {
  const span = Math.max(1, t1 - t0);
  const ok = Number.isFinite(t0) && t0 > 0;
  return (
    <section className={`timeline ${live ? "is-live" : ""}`} aria-label="Línea de tiempo">
      {live ? (
        <button className={`btn live-follow ${follow ? "on" : ""}`} onClick={onFollow} aria-pressed={follow}>
          {follow ? "En vivo" : "Volver a en vivo"}
        </button>
      ) : (
        <span className="timeline-mode">
          Revisión{downsampledMs ? ` · 1 punto cada ${(downsampledMs / 1000).toFixed(1)} s` : ""}
        </span>
      )}
      <div className="scrub">
        <div className="band" aria-hidden="true" />
        <input
          type="range"
          min={0}
          max={span}
          step={100}
          value={ok && Number.isFinite(now) ? Math.min(span, Math.max(0, now - t0)) : span}
          disabled={!ok}
          aria-label="Instante mostrado"
          aria-valuetext={fmtClock(now)}
          onChange={(e) => onSeek(t0 + Number(e.target.value))}
        />
      </div>
      <p className="clock">
        <span className="num">{fmtClock(now)}</span>
        <span className="muted">
          {" "}
          {fmtClock(t0)}–{fmtClock(t1)}
        </span>
      </p>
    </section>
  );
}
