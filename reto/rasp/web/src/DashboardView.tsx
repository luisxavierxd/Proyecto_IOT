// Tablero: pestañas de tableros, modo edición (arrastrar, redimensionar, agregar y quitar
// paneles) y la cuadrícula. Se guarda solo en el navegador; Exportar baja el JSON para el repo.
import { useEffect, useRef, useState } from "react";
import ReactGridLayout, { useContainerWidth } from "react-grid-layout";
import "react-grid-layout/css/styles.css";
import "react-resizable/css/styles.css";
import {
  addPanel,
  COLS,
  defaultDashboards,
  loadStored,
  newId,
  PANEL_KINDS,
  parseFile,
  removePanel,
  ROW_PX,
  store,
  toFile,
  updatePanel,
  type Dashboard,
  type GridItem,
  type PanelKind,
} from "./dashboard";
import { PanelBody } from "./panels";
import type { PanelCtx } from "./readings";

const ACTIVE_KEY = "ductobot-dashboard-active";
const NARROW_PX = 760; // debajo de esto: versión móvil (paneles apilados, sin editar)
const MARGIN = 10;

/** Versión móvil: los números chicos van de dos en dos; lo demás ocupa todo el ancho.
 *  La altura de cada panel la pone App.css (.stack-<tipo>), pensada para el teléfono. */
const HALF_WIDTH = new Set<PanelKind>(["stat"]);

function storedActive(ids: string[]): string {
  // ?tablero=diagnostico (marcadores) gana sobre lo guardado
  const fromUrl = new URLSearchParams(location.search).get("tablero");
  if (fromUrl && ids.includes(fromUrl)) return fromUrl;
  try {
    const v = localStorage.getItem(ACTIVE_KEY);
    if (v && ids.includes(v)) return v;
  } catch {
    /* sin almacenamiento */
  }
  return ids[0];
}

export function DashboardView({ ctx }: { ctx: PanelCtx }) {
  const [dashboards, setDashboards] = useState<Dashboard[]>(loadStored);
  const [active, setActive] = useState(() =>
    storedActive(dashboards.map((d) => d.id)),
  );
  const [editing, setEditing] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const importInput = useRef<HTMLInputElement>(null);
  const { width, containerRef, mounted } = useContainerWidth();

  const dash = dashboards.find((d) => d.id === active) ?? dashboards[0];

  useEffect(() => store(dashboards), [dashboards]);
  useEffect(() => {
    try {
      localStorage.setItem(ACTIVE_KEY, dash.id);
    } catch {
      /* sin almacenamiento */
    }
  }, [dash.id]);

  const update = (fn: (d: Dashboard) => Dashboard) =>
    setDashboards((ds) => ds.map((d) => (d.id === dash.id ? fn(d) : d)));

  const exportFile = () => {
    const blob = new Blob(
      [JSON.stringify(toFile(dashboards), null, 2) + "\n"],
      {
        type: "application/json",
      },
    );
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "ductobot-tableros.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const importFile = async (f: File) => {
    try {
      const ds = parseFile(JSON.parse(await f.text()));
      if (!ds) throw new Error("no es un archivo de tableros");
      setDashboards(ds);
      setActive(ds[0].id);
      setNotice(`Importados ${ds.length} tablero(s) de ${f.name}.`);
    } catch (e) {
      setNotice(
        `No se pudo importar: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  };

  const narrow = mounted && width < NARROW_PX;
  // en el teléfono no se edita (arrastrar y redimensionar no se presta al touch)
  const editingNow = editing && !narrow;

  return (
    <section className={`dash ${editingNow ? "is-editing" : ""} ${narrow ? "is-narrow" : ""}`}>
      <div className="dash-bar">
        <div className="dash-tabs" role="tablist" aria-label="Tableros">
          {dashboards.map((d) => (
            <button
              key={d.id}
              role="tab"
              aria-selected={d.id === dash.id}
              className={`dash-tab ${d.id === dash.id ? "on" : ""}`}
              onClick={() => setActive(d.id)}
            >
              {d.name}
            </button>
          ))}
          {editingNow && (
            <button
              className="dash-tab add"
              onClick={() => {
                const id = newId(
                  "tablero",
                  dashboards.map((d) => d.id),
                );
                setDashboards((ds) => [
                  ...ds,
                  { id, name: "Nuevo tablero", panels: [], layout: [] },
                ]);
                setActive(id);
              }}
            >
              + Tablero
            </button>
          )}
        </div>
        <div className="dash-actions">
          {editingNow && (
            <>
              <label className="dash-name">
                Nombre
                <input
                  value={dash.name}
                  onChange={(e) =>
                    update((d) => ({ ...d, name: e.target.value }))
                  }
                />
              </label>
              <select
                className="btn small"
                value=""
                aria-label="Agregar panel"
                onChange={(e) => {
                  if (e.target.value)
                    update((d) => addPanel(d, e.target.value as PanelKind));
                }}
              >
                <option value="">+ Panel…</option>
                {PANEL_KINDS.map((k) => (
                  <option key={k.kind} value={k.kind}>
                    {k.label}
                  </option>
                ))}
              </select>
              <button className="btn small" onClick={exportFile}>
                Exportar
              </button>
              <button
                className="btn small"
                onClick={() => importInput.current?.click()}
              >
                Importar
              </button>
              {dashboards.length > 1 && (
                <button
                  className="btn small"
                  onClick={() => {
                    const rest = dashboards.filter((d) => d.id !== dash.id);
                    setDashboards(rest);
                    setActive(rest[0].id);
                  }}
                >
                  Borrar tablero
                </button>
              )}
              <button
                className={`btn small ${confirmReset ? "danger" : ""}`}
                onClick={() => {
                  if (!confirmReset) {
                    setConfirmReset(true);
                    setTimeout(() => setConfirmReset(false), 4000);
                    return;
                  }
                  const ds = defaultDashboards();
                  setDashboards(ds);
                  setActive(ds[0].id);
                  setConfirmReset(false);
                  setNotice("Tableros restablecidos a los del repositorio.");
                }}
              >
                {confirmReset ? "¿Seguro? Restablecer" : "Restablecer"}
              </button>
            </>
          )}
          <button
            className={`btn small ${editing ? "primary" : ""}`}
            aria-pressed={editing}
            onClick={() => setEditing((v) => !v)}
          >
            {editing ? "Listo" : "Editar"}
          </button>
        </div>
        <input
          ref={importInput}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void importFile(f);
            e.target.value = "";
          }}
        />
      </div>
      {notice && (
        <p className="dash-notice" role="status">
          {notice}{" "}
          <button
            className="chip-x"
            aria-label="Cerrar aviso"
            onClick={() => setNotice(null)}
          >
            ×
          </button>
        </p>
      )}

      <div ref={containerRef} className="dash-grid">
        {dash.panels.length === 0 && (
          <p className="muted pad">
            Tablero vacío.{" "}
            {editingNow
              ? "Agrega paneles con «+ Panel…»."
              : "Pulsa «Editar» para agregar paneles."}
          </p>
        )}
        {mounted && narrow && (
          <div className="dash-stack">
            {[...dash.layout]
              .sort((a, b) => a.y - b.y || a.x - b.x)
              .map((g) => {
                const kind = dash.panels.find((p) => p.id === g.i)?.kind;
                if (!kind) return null;
                return (
                  <div
                    key={g.i}
                    className={`stack-item stack-${kind} ${HALF_WIDTH.has(kind) ? "half" : ""}`}
                  >
                    <PanelFrame
                      dash={dash}
                      id={g.i}
                      ctx={ctx}
                      editing={false}
                      update={update}
                    />
                  </div>
                );
              })}
          </div>
        )}
        {mounted && !narrow && (
          <ReactGridLayout
            width={width}
            layout={dash.layout}
            gridConfig={{
              cols: COLS,
              rowHeight: ROW_PX,
              margin: [MARGIN, MARGIN],
              containerPadding: [0, 0],
            }}
            dragConfig={{
              enabled: editingNow,
              handle: ".panel-head",
              cancel: ".panel-x, .panel-title-input",
            }}
            resizeConfig={{ enabled: editingNow, handles: ["se"] }}
            onLayoutChange={(layout) => {
              const next: GridItem[] = layout.map(({ i, x, y, w, h }) => ({
                i,
                x,
                y,
                w,
                h,
              }));
              const same =
                next.length === dash.layout.length &&
                next.every((g) => {
                  const o = dash.layout.find((x) => x.i === g.i);
                  return (
                    o &&
                    o.x === g.x &&
                    o.y === g.y &&
                    o.w === g.w &&
                    o.h === g.h
                  );
                });
              if (!same) update((d) => ({ ...d, layout: next }));
            }}
          >
            {dash.layout.map((g) => (
              <div key={g.i}>
                <PanelFrame
                  dash={dash}
                  id={g.i}
                  ctx={ctx}
                  editing={editingNow}
                  update={update}
                />
              </div>
            ))}
          </ReactGridLayout>
        )}
      </div>
    </section>
  );
}

function PanelFrame({
  dash,
  id,
  ctx,
  editing,
  update,
}: {
  dash: Dashboard;
  id: string;
  ctx: PanelCtx;
  editing: boolean;
  update: (fn: (d: Dashboard) => Dashboard) => void;
}) {
  const spec = dash.panels.find((p) => p.id === id);
  if (!spec) return null;
  const label =
    PANEL_KINDS.find((k) => k.kind === spec.kind)?.label ?? spec.kind;
  return (
    <article className={`panel panel-${spec.kind}`}>
      <header className="panel-head">
        {editing ? (
          <input
            className="panel-title-input"
            value={spec.title ?? ""}
            placeholder={label}
            aria-label="Título del panel"
            onChange={(e) =>
              update((d) => updatePanel(d, id, { title: e.target.value }))
            }
            onMouseDown={(e) => e.stopPropagation()}
          />
        ) : (
          <h2 className="panel-title">{spec.title || label}</h2>
        )}
        {editing && (
          <button
            className="panel-x"
            aria-label={`Quitar ${spec.title || label}`}
            onClick={() => update((d) => removePanel(d, id))}
          >
            ×
          </button>
        )}
      </header>
      <div className="panel-body">
        <PanelBody
          spec={spec}
          ctx={ctx}
          onChange={(patch) => update((d) => updatePanel(d, id, patch))}
        />
      </div>
    </article>
  );
}
