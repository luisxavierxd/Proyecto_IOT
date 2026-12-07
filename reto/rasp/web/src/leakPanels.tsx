// Paneles de la inspección visual y de fugas: Video en vivo (GoPro por el proxy /video/), Tubería
// (diagrama con la franja de TDS, la boya y cada fuga) y Fugas (tarjetas con foto). La selección de
// una fuga (ctx.leak) se comparte con el Perfil de TDS.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { fmt, fmtAge, fmtClock } from "./fields";
import {
  heatStrip,
  layoutMarkers,
  maxDistance,
  newestLeak,
  ORIGIN_LABEL,
  photoUrl,
  pipeLength,
  pipeScale,
  pipeTicks,
  type Leak,
  type LeakOrigin,
} from "./leaks";
import { cardinal, normDeg, read, tdsLevel, timeAtDistance, TDS_CRIT, TDS_WARN, type PanelCtx } from "./readings";
import { TunelVista } from "./tunel/TunelVista";
import {
  capture,
  DETECCIONES_POLL_MS,
  detectorLabel,
  ESTADO_POLL_MS,
  fetchDetecciones,
  fetchEstado,
  SNAPSHOT_URL,
  STREAM_URL,
  type Detection,
  type VideoEstado,
} from "./video";

// ─── piezas comunes ──────────────────────────────────────────────────────────

/** Forma de cada origen (también en la leyenda): cámara = círculo, TDS = gota, manual = rombo. */
function LeakGlyph({ origen, size = 6 }: { origen: LeakOrigin; size?: number }) {
  const s = size;
  if (origen === "camara") return <circle r={s} />;
  if (origen === "tds")
    return (
      <path
        d={`M0,${-1.5 * s} C${0.6 * s},${-0.6 * s} ${s},0 ${s},${0.35 * s} A${s},${s} 0 0 1 ${-s},${0.35 * s} C${-s},0 ${-0.6 * s},${-0.6 * s} 0,${-1.5 * s} Z`}
      />
    );
  return <polygon points={`0,${-1.25 * s} ${1.1 * s},0 0,${1.25 * s} ${-1.1 * s},0`} />;
}

function GlyphIcon({ origen }: { origen: LeakOrigin }) {
  return (
    <svg className={`glyph leak-${origen}`} viewBox="-9 -10 18 18" aria-hidden="true">
      <LeakGlyph origen={origen} size={6} />
    </svg>
  );
}

function OriginChip({ origen }: { origen: LeakOrigin }) {
  return (
    <span className={`origin-chip leak-${origen}`}>
      <GlyphIcon origen={origen} />
      {ORIGIN_LABEL[origen]}
    </span>
  );
}

const pct = (v: number) => (Number.isFinite(v) ? `${Math.round(v * 100)} %` : "–");
const leakNumber = (leaks: Leak[], i: number) => leaks.length - i; // #1 = la primera de la corrida

/** Tamaño de un elemento (para dibujar el SVG en píxeles reales: el texto no se deforma). */
function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

// ─── video en vivo ───────────────────────────────────────────────────────────

const RETRY_MS = 2500;
const TOAST_MS = 4000;

/**
 * Cajas de detección encima del video, en vectores (nítidas a cualquier tamaño). El SVG usa las mismas
 * medidas que el cuadro (viewBox ancho×alto) y "meet", igual que el object-fit: contain del <img>,
 * así que las cajas caen justo sobre la imagen aunque queden franjas a los lados.
 */
function VideoCajas({ cajas, ancho, alto }: { cajas: Detection[]; ancho: number; alto: number }) {
  const letra = alto / 20; // ~12 px de etiqueta en un video de 240 px de alto; escala con el panel
  return (
    <svg className="video-cajas" viewBox={`0 0 ${ancho} ${alto}`} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
      {cajas.map((d, i) => {
        const x = d.x * ancho;
        const y = d.y * alto;
        const w = d.w * ancho;
        const h = d.h * alto;
        const texto = `${d.clase} ${Math.round(d.score * 100)}%`;
        const tw = texto.length * letra * 0.6 + letra * 0.6;
        const th = letra * 1.35;
        const ty = y - th - 2 >= 0 ? y - th - 2 : y + h + 2; // arriba de la caja, o abajo si no cabe
        const tx = Math.min(Math.max(0, x - 1), ancho - tw);
        return (
          <g key={i}>
            <rect className="caja-sombra" x={x} y={y} width={w} height={h} />
            <rect className="caja" x={x} y={y} width={w} height={h} />
            <rect className="caja-etiqueta" x={tx} y={ty} width={tw} height={th} rx={letra * 0.2} />
            <text className="caja-texto" x={tx + letra * 0.3} y={ty + th * 0.74} fontSize={letra}>
              {texto}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function VideoPanel({ ctx }: { ctx: PanelCtx }) {
  const [estado, setEstado] = useState<VideoEstado | null>(null);
  const [down, setDown] = useState(false); // /estado no responde
  const [streamKey, setStreamKey] = useState(0);
  const [toast, setToast] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const wasOnline = useRef(false);

  // /estado cada segundo; al volver la señal se vuelve a abrir el stream (img con otra key)
  useEffect(() => {
    let alive = true;
    let h: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const e = await fetchEstado();
        if (!alive) return;
        setEstado(e);
        setDown(false);
        if (e.conectada && !wasOnline.current) setStreamKey((k) => k + 1);
        wasOnline.current = e.conectada;
      } catch {
        if (!alive) return;
        setDown(true);
        wasOnline.current = false;
      }
      h = setTimeout(() => void tick(), ESTADO_POLL_MS);
    };
    void tick();
    return () => {
      alive = false;
      clearTimeout(h);
    };
  }, []);

  // cajas de detección cada ~150 ms mientras hay video: se dibujan encima del stream (que viene limpio)
  const [cajas, setCajas] = useState<Detection[]>([]);
  const conectada = !down && !!estado?.conectada;
  useEffect(() => {
    if (!conectada) return; // sin video el overlay ni se dibuja (online es falso)
    let alive = true;
    let h: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const d = await fetchDetecciones();
        if (alive) setCajas(d);
      } catch {
        if (alive) setCajas([]);
      }
      if (alive) h = setTimeout(() => void tick(), DETECCIONES_POLL_MS);
    };
    void tick();
    return () => {
      alive = false;
      clearTimeout(h);
    };
  }, [conectada]);

  useEffect(() => {
    if (!toast) return;
    const h = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(h);
  }, [toast]);

  const online = !down && !!estado?.conectada;
  const dist = read(ctx, "telemetria:distancia_m").value;
  const rumbo = read(ctx, "telemetria:rumbo_deg").value;
  const dets = online ? (estado?.detecciones ?? []) : [];

  const mark = async () => {
    setBusy(true);
    try {
      const foto = await capture();
      const where = Number.isFinite(dist) ? ` a ${fmt(dist, 1)} m` : "";
      setToast({ text: `Fuga marcada${where}${foto ? ` · foto ${foto}` : ""}. El receptor la registra.` });
    } catch (e) {
      setToast({ text: `No se pudo marcar la fuga: ${e instanceof Error ? e.message : String(e)}`, bad: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="video">
      {ctx.demo ? (
        <TunelVista />
      ) : online ? (
        <img
          key={streamKey}
          className="video-img"
          src={`${STREAM_URL}?k=${streamKey}`}
          alt="Video en vivo de la GoPro"
          onError={() => setTimeout(() => setStreamKey((k) => k + 1), RETRY_MS)}
        />
      ) : (
        <div className="video-off" role="status">
          <svg viewBox="0 0 48 48" aria-hidden="true" className="video-off-icon">
            <rect x="4" y="12" width="30" height="24" rx="3" />
            <path d="M34 20 L44 14 L44 34 L34 28 Z" />
            <line x1="6" y1="42" x2="42" y2="6" />
          </svg>
          <p className="video-off-title">Cámara sin señal</p>
          <p className="hint">
            {down || !estado
              ? "El servicio de video de la Pi (puerto 8090) no responde."
              : "La GoPro no está transmitiendo."}{" "}
            Reintentando…
          </p>
        </div>
      )}

      {online && !ctx.demo && cajas.length > 0 && (
        <VideoCajas cajas={cajas} ancho={estado?.ancho ?? 432} alto={estado?.alto ?? 240} />
      )}

      <div className="video-hud tl">
        <span className={`vid-badge ${online ? "on" : "off"}`}>
          <span className="vid-dot" aria-hidden="true" />
          {online ? "En vivo" : "Sin señal"}
        </span>
        {online && Number.isFinite(estado?.fps ?? NaN) && <span className="vid-badge">{fmt(estado!.fps, 1)} fps</span>}
        {estado && !down && <span className="vid-badge">Detector: {detectorLabel(estado.detector)}</span>}
        {estado && !down && estado.fotos > 0 && <span className="vid-badge">{estado.fotos} fotos</span>}
      </div>

      {(Number.isFinite(dist) || Number.isFinite(rumbo)) && (
      <div className="video-hud tr">
        <span className="vid-read">
          <span className="num">{fmt(dist, 1)}</span>
          <span className="unit">m</span>
        </span>
        <span className="vid-read">
          <span className="num">{Number.isFinite(rumbo) ? `${fmt(normDeg(rumbo), 0)}°` : "–"}</span>
          <span className="unit">{cardinal(rumbo)}</span>
        </span>
        {!ctx.live && <span className="vid-note">datos del instante mostrado</span>}
      </div>
      )}

      {dets.length > 0 && (
        <ul className="video-hud bl" aria-label="Detecciones">
          <li className="vid-badge warn">
            {dets.length} {dets.length === 1 ? "detección" : "detecciones"}
          </li>
          {dets.slice(0, 4).map((d, i) => (
            <li key={i} className="vid-badge">
              {d.clase} {pct(d.score)}
            </li>
          ))}
        </ul>
      )}

      {/* En la versión pública (Cloudflare) no van «Foto» ni «Marcar fuga» */}
      {!ctx.readOnly && (
        <div className="video-hud br">
          {!ctx.demo && (
          <a
            className={`btn small vid-btn ${online ? "" : "disabled"}`}
            href={SNAPSHOT_URL}
            download="ductobot.jpg"
            aria-disabled={!online}
            onClick={(e) => {
              if (!online) return e.preventDefault();
              // nombre con la hora al momento del clic
              e.currentTarget.download = `ductobot-${new Date().toISOString().replace(/[:.]/g, "-")}.jpg`;
            }}
          >
            Foto
          </a>
          )}
          <button className="btn small primary vid-btn" disabled={!online || busy} onClick={() => void mark()}>
            {busy ? "Marcando…" : "Marcar fuga"}
          </button>
        </div>
      )}

      {toast && (
        <p className={`video-toast ${toast.bad ? "bad" : ""}`} role="status">
          {toast.text}
        </p>
      )}
    </div>
  );
}

// ─── tubería ─────────────────────────────────────────────────────────────────

const PIPE_H = 30;
const PAD_L = 16;
const PAD_R = 22;
const LANE_PX = 20;

export function PipePanel({ ctx }: { ctx: PanelCtx }) {
  const [hostRef, size] = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const tb = ctx.session.tables.telemetria;
  const dist = tb.num.get("distancia_m");
  const tds = tb.num.get("tds_ppm");
  const reach = useMemo(() => (dist ? maxDistance(tb.t, dist, ctx.now) : NaN), [tb, dist, ctx.now]);
  const length = pipeLength(reach, ctx.leaks);
  const heat = useMemo(
    () => (dist && tds ? heatStrip(tb.t, dist, tds, length, ctx.now) : []),
    [tb, dist, tds, length, ctx.now],
  );
  const pos = read(ctx, "telemetria:distancia_m").value;
  const peak = heat.reduce<{ m: number; ppm: number } | null>(
    (best, c) => (Number.isFinite(c.ppm) && (!best || c.ppm > best.ppm) ? c : best),
    null,
  );
  const fresh = newestLeak(ctx.leaks, ctx.now);

  const { w, h } = size;
  const s = pipeScale(length, PAD_L, Math.max(PAD_L + 50, w - PAD_R));
  const ticks = pipeTicks(s);
  const markers = layoutMarkers(ctx.leaks, s);
  const lanes = Math.max(1, ...markers.map((m) => m.lane + 1));
  // la tubería va abajo (con las etiquetas de metros debajo) y los marcadores suben desde ella
  const pipeTop = Math.max(24 + lanes * LANE_PX, h - PIPE_H - 26);
  const pipeMid = pipeTop + PIPE_H / 2;
  const hovered = markers.find((m) => m.leak.t === hover);

  const seekTo = (m: number) => {
    if (!dist) return;
    const t = timeAtDistance(tb.t, dist, m);
    if (Number.isFinite(t)) ctx.seek(t);
  };

  return (
    <div className="pipe">
      <div className="pipe-head">
        <p className="pipe-sum">
          <span className={`num ${ctx.leaks.length ? "lv-crit" : ""}`}>{ctx.leaks.length}</span>{" "}
          {ctx.leaks.length === 1 ? "fuga" : "fugas"}
          <span className="muted">
            {" · recorrido "}
            {Number.isFinite(reach) ? `${fmt(reach, 1)} m` : "–"}
            {peak && (
              <>
                {" · TDS máx. "}
                <span className={`lv-${tdsLevel(peak.ppm) ?? "none"}`}>{fmt(peak.ppm, 0)} ppm</span> en el metro {peak.m}–
                {peak.m + 1}
              </>
            )}
          </span>
        </p>
        <ul className="legend-inline">
          {(["camara", "tds", "manual"] as LeakOrigin[]).map((o) => (
            <li key={o}>
              <GlyphIcon origen={o} /> {ORIGIN_LABEL[o]}
            </li>
          ))}
          <li>
            <span className="sw lv-bg-ok" /> &lt; {TDS_WARN}
          </li>
          <li>
            <span className="sw lv-bg-warn" /> {TDS_WARN}–{TDS_CRIT}
          </li>
          <li>
            <span className="sw lv-bg-crit" /> &gt; {TDS_CRIT} ppm
          </li>
        </ul>
      </div>
      <div className="pipe-canvas" ref={hostRef}>
        {w > 0 && h > 0 && (
          <svg width={w} height={h} role="img" aria-label={`Tubería de ${length} m con ${ctx.leaks.length} fugas`}>
            {/* cuerpo de la tubería; clic = saltar al instante en que la boya pasó por ahí */}
            <rect
              className="pipe-body"
              x={s.x0 - 6}
              y={pipeTop}
              width={s.x1 - s.x0 + 12}
              height={PIPE_H}
              rx={PIPE_H / 2}
              onClick={(e) => {
                const r = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
                seekTo(s.m(e.clientX - r.left));
              }}
            />
            {heat.map((c) =>
              Number.isFinite(c.ppm) ? (
                <rect
                  key={c.m}
                  className={`pipe-heat lv-fill-${tdsLevel(c.ppm)}`}
                  x={s.x(c.m)}
                  y={pipeTop + 7}
                  width={Math.max(1, s.x(c.m + 1) - s.x(c.m) - 0.5)}
                  height={PIPE_H - 14}
                >
                  <title>{`Metro ${c.m}–${c.m + 1}: TDS máx. ${fmt(c.ppm, 0)} ppm`}</title>
                </rect>
              ) : null,
            )}
            {/* tramo aún no recorrido */}
            {Number.isFinite(reach) && reach < length && (
              <rect
                className="pipe-unexplored"
                x={s.x(reach)}
                y={pipeTop + 2}
                width={s.x1 - s.x(reach)}
                height={PIPE_H - 4}
              />
            )}
            {/* metros */}
            {ticks.minor.map((m) => (
              <line key={`n${m}`} className="pipe-tick" x1={s.x(m)} x2={s.x(m)} y1={pipeTop + PIPE_H + 2} y2={pipeTop + PIPE_H + 6} />
            ))}
            {ticks.major.map((m) => (
              <g key={`j${m}`}>
                <line className="pipe-tick major" x1={s.x(m)} x2={s.x(m)} y1={pipeTop + PIPE_H + 2} y2={pipeTop + PIPE_H + 9} />
                <text className="pipe-label" x={s.x(m)} y={pipeTop + PIPE_H + 21}>
                  {m} m
                </text>
              </g>
            ))}
            {/* boya */}
            {Number.isFinite(pos) && (
              <g className="pipe-boya" transform={`translate(${s.x(pos)},${pipeMid})`}>
                <line y1={-PIPE_H / 2 - 6} y2={PIPE_H / 2 + 2} />
                <circle r={PIPE_H / 2 - 4} />
                <circle className="pipe-boya-core" r={4} />
                <title>{`Boya a ${fmt(pos, 2)} m`}</title>
              </g>
            )}
            {/* fugas */}
            {markers.map(({ leak, x, lane }) => {
              const sel = leak.t === ctx.leak;
              const headY = pipeTop - 12 - lane * LANE_PX;
              return (
                <g
                  key={leak.t}
                  className={`pipe-leak leak-${leak.origen} ${sel ? "sel" : ""} ${fresh?.t === leak.t ? "fresh" : ""}`}
                  role="button"
                  tabIndex={0}
                  aria-pressed={sel}
                  aria-label={`Fuga a ${fmt(leak.distancia, 1)} m (${ORIGIN_LABEL[leak.origen]})`}
                  onMouseEnter={() => setHover(leak.t)}
                  onMouseLeave={() => setHover(null)}
                  onFocus={() => setHover(leak.t)}
                  onBlur={() => setHover(null)}
                  onClick={() => ctx.pickLeak(leak.t)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      ctx.pickLeak(leak.t);
                    }
                  }}
                >
                  <line className="pipe-leak-stem" x1={x} x2={x} y1={headY} y2={pipeTop + PIPE_H - 4} />
                  <g transform={`translate(${x},${headY})`}>
                    {sel && <circle className="pipe-leak-ring" r={12} />}
                    <LeakGlyph origen={leak.origen} size={sel ? 8 : 6.5} />
                  </g>
                </g>
              );
            })}
          </svg>
        )}
        {hovered && (
          <div
            className="pipe-tip"
            style={{
              left: Math.min(Math.max(hovered.x, 90), w - 90),
              top: pipeTop - 12 - hovered.lane * LANE_PX - 14,
            }}
            role="tooltip"
          >
            <LeakSummary leak={hovered.leak} n={leakNumber(ctx.leaks, ctx.leaks.indexOf(hovered.leak))} />
          </div>
        )}
        {ctx.leaks.length === 0 && !Number.isFinite(reach) && (
          <p className="pipe-empty muted small">Sin datos de distancia en esta corrida todavía.</p>
        )}
      </div>
    </div>
  );
}

function LeakSummary({ leak, n }: { leak: Leak; n: number }) {
  return (
    <>
      <p className="tip-title">
        Fuga #{n} · a {fmt(leak.distancia, 1)} m
      </p>
      <p className="tip-row">
        {fmtClock(leak.t)} · {ORIGIN_LABEL[leak.origen]} · confianza {pct(leak.confianza)}
      </p>
      <p className="tip-row">
        TDS <span className={`lv-${tdsLevel(leak.tds) ?? "none"}`}>{fmt(leak.tds, 0)} ppm</span>
        {leak.foto ? " · con foto" : ""}
      </p>
    </>
  );
}

// ─── fugas ───────────────────────────────────────────────────────────────────

export function LeaksPanel({ ctx }: { ctx: PanelCtx }) {
  const [broken, setBroken] = useState<Set<string>>(() => new Set());
  const [viewing, setViewing] = useState<number | null>(null); // t de la fuga abierta en grande
  const items = useRef(new Map<number, HTMLLIElement>());
  const leaks = ctx.leaks;
  const fresh = newestLeak(leaks, ctx.now);

  // al elegir una fuga en la Tubería, traerla a la vista en la lista
  useEffect(() => {
    if (Number.isFinite(ctx.leak)) items.current.get(ctx.leak)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [ctx.leak]);

  if (leaks.length === 0)
    return (
      <div className="leaks-empty">
        <p className="muted">Sin fugas registradas en esta corrida.</p>
        <p className="hint">Aparecen aquí cuando la cámara o el TDS detectan una, o con «Marcar fuga» en el video (en la red del equipo).</p>
      </div>
    );

  const withPhoto = leaks.filter((l) => photoUrl(l.foto) && !broken.has(l.foto));
  const markBroken = (f: string) => setBroken((b) => (b.has(f) ? b : new Set(b).add(f)));

  return (
    <>
      <ul className="leaks" aria-label="Fugas, de la más reciente a la más vieja">
        {leaks.map((l, i) => {
          const url = photoUrl(l.foto);
          const sel = l.t === ctx.leak;
          const lv = tdsLevel(l.tds);
          return (
            <li
              key={l.t}
              ref={(el) => {
                if (el) items.current.set(l.t, el);
                else items.current.delete(l.t);
              }}
              className={`leak ${sel ? "sel" : ""} ${fresh?.t === l.t ? "fresh" : ""}`}
            >
              {url && !broken.has(l.foto) ? (
                <button className="leak-thumb" onClick={() => setViewing(l.t)} aria-label={`Ver foto de la fuga #${leakNumber(leaks, i)}`}>
                  <img src={url} alt="" loading="lazy" onError={() => markBroken(l.foto)} />
                </button>
              ) : (
                <span className={`leak-thumb none leak-${l.origen}`} aria-hidden="true">
                  <svg viewBox="-12 -12 24 24">
                    <LeakGlyph origen={l.origen} size={7} />
                  </svg>
                  <span>sin foto</span>
                </span>
              )}
              <button className="leak-info" aria-pressed={sel} onClick={() => ctx.pickLeak(l.t)}>
                <span className="leak-top">
                  <span className="leak-dist">
                    a <span className="num">{fmt(l.distancia, 1)}</span> <span className="unit">m</span>
                  </span>
                  <span className="leak-n">#{leakNumber(leaks, i)}</span>
                </span>
                <span className="leak-meta">
                  <OriginChip origen={l.origen} />
                  <span className="leak-kv">
                    conf. <b>{pct(l.confianza)}</b>
                  </span>
                  <span className="leak-kv">
                    TDS <b className={`lv-${lv ?? "none"}`}>{fmt(l.tds, 0)}</b> ppm
                  </span>
                </span>
                <span className="leak-time dim">
                  {fmtClock(l.t)}
                  {ctx.polling && <> · {fmtAge((ctx.wallNow - l.t) / 1000)}</>}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {viewing !== null && (
        <Lightbox
          leaks={withPhoto}
          all={leaks}
          at={viewing}
          onMove={setViewing}
          onClose={() => setViewing(null)}
          onBroken={markBroken}
        />
      )}
    </>
  );
}

/** Foto en grande, en un portal (los paneles de la cuadrícula usan transform y recortarían un fixed). */
function Lightbox({
  leaks,
  all,
  at,
  onMove,
  onClose,
  onBroken,
}: {
  leaks: Leak[];
  all: Leak[];
  at: number;
  onMove: (t: number) => void;
  onClose: () => void;
  onBroken: (foto: string) => void;
}) {
  const i = leaks.findIndex((l) => l.t === at);
  const leak = leaks[i];
  const closeBtn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    closeBtn.current?.focus();
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowLeft" && i > 0) onMove(leaks[i - 1].t);
      else if (e.key === "ArrowRight" && i >= 0 && i < leaks.length - 1) onMove(leaks[i + 1].t);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [i, leaks, onMove, onClose]);
  // la foto dejó de existir (archivo roto o cambio de corrida): cerrar
  useEffect(() => {
    if (!leak) onClose();
  }, [leak, onClose]);
  if (!leak) return null;
  const url = photoUrl(leak.foto)!;
  const nav = (label: string, to: number | undefined, children: ReactNode) => (
    <button className="btn small" disabled={to === undefined} aria-label={label} onClick={() => to !== undefined && onMove(to)}>
      {children}
    </button>
  );
  return createPortal(
    <div className="lightbox" role="dialog" aria-modal="true" aria-label={`Foto de la fuga a ${fmt(leak.distancia, 1)} m`} onClick={onClose}>
      <figure className="lightbox-fig" onClick={(e) => e.stopPropagation()}>
        <img src={url} alt={`Fuga a ${fmt(leak.distancia, 1)} m`} onError={() => onBroken(leak.foto)} />
        <figcaption>
          <div className="tip-text">
            <LeakSummary leak={leak} n={leakNumber(all, all.indexOf(leak))} />
          </div>
          <div className="lightbox-actions">
            {nav("Fuga más reciente", leaks[i - 1]?.t, "‹")}
            {nav("Fuga anterior", leaks[i + 1]?.t, "›")}
            <a className="btn small" href={url} target="_blank" rel="noreferrer">
              Abrir original
            </a>
            <button ref={closeBtn} className="btn small primary" onClick={onClose}>
              Cerrar
            </button>
          </div>
        </figcaption>
      </figure>
    </div>,
    document.body,
  );
}
