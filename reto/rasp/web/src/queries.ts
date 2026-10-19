// Consultas Flux del dashboard (adaptadas de TelemetryStack) para el esquema de Ductobot que escribe
// reto/rasp/receptor/receptor.py: measurements telemetria, estado_pi, eventos y fugas, todas con los
// tags corrida (p. ej. 20261018-175603) y equipo=ductobot; eventos además lleva el tag boton y fugas
// el tag origen (camara | tds | manual) con los campos distancia_m, confianza, tds_ppm y foto.
import { fluxString, fluxTime, type Row } from "./influx";
import type { MeasKey } from "./session";

/** Hasta dónde atrás se buscan corridas en el selector. */
export const RUNS_LOOKBACK = "-30d";
/** Tag que separa las corridas (cada arranque del receptor). */
export const RUN_TAG = "corrida";
/** Uid del dashboard de Grafana provisionado (grafana/provisioning/dashboards/ductobot). */
export const GRAFANA_DASHBOARD = "ductobot-influx";

export interface FetchSpec {
  meas: MeasKey;
  /** Valor del tag corrida. */
  run: string;
  start: number; // ms
  stop?: number; // ms; sin stop = hasta ahora
  every?: number; // ms; aggregateWindow solo en revisión con muchos puntos
}

const DROP = ["_start", "_stop", "_measurement", "equipo", RUN_TAG];

export function buildFlux(bucket: string, s: FetchSpec): string {
  const stop = s.stop !== undefined ? `, stop: ${fluxTime(s.stop + 1)}` : "";
  const lines = [
    `from(bucket: ${fluxString(bucket)})`,
    `  |> range(start: ${fluxTime(s.start)}${stop})`,
    `  |> filter(fn: (r) => r._measurement == ${fluxString(s.meas)})`,
    `  |> filter(fn: (r) => r[${fluxString(RUN_TAG)}] == ${fluxString(s.run)})`,
  ];
  // eventos y fugas son sucesos sueltos: nunca se promedian
  if (s.every && s.every > 0 && s.meas !== "eventos" && s.meas !== "fugas")
    lines.push(`  |> aggregateWindow(every: ${Math.ceil(s.every)}ms, fn: mean, createEmpty: false)`);
  lines.push(
    `  |> pivot(rowKey: ["_time"], columnKey: ["_field"], valueColumn: "_value")`,
    `  |> drop(columns: [${DROP.map(fluxString).join(", ")}])`,
    `  |> group()`,
    `  |> sort(columns: ["_time"])`,
  );
  return lines.join("\n");
}

export interface RunInfo {
  run: string; // valor del tag corrida
  first: number; // ms del primer dato
  last: number; // ms del último dato
}

/**
 * Primer o último dato de cada corrida. first()/last() por serie se resuelven en el motor de
 * almacenamiento (rápido aunque haya mucho). Se mira telemetria (seq) y estado_pi (temp_cpu):
 * una corrida sin la S3 conectada solo tiene estado de la Pi.
 */
export function runsFlux(bucket: string, which: "first" | "last"): string {
  return [
    `from(bucket: ${fluxString(bucket)})`,
    `  |> range(start: ${RUNS_LOOKBACK})`,
    `  |> filter(fn: (r) => (r._measurement == "telemetria" and r._field == "seq") or (r._measurement == "estado_pi" and r._field == "temp_cpu"))`,
    `  |> ${which}()`,
    `  |> keep(columns: ["_time", ${fluxString(RUN_TAG)}])`,
  ].join("\n");
}

/** Une las filas de first() y last() en una lista de corridas, de la más reciente a la más vieja. */
export function runsFromRows(firstRows: Row[], lastRows: Row[]): RunInfo[] {
  const runs = new Map<string, RunInfo>();
  const get = (r: Row): RunInfo | null => {
    const id = r[RUN_TAG];
    if (typeof id !== "string" || !id || typeof r._time !== "number") return null;
    let info = runs.get(id);
    if (!info) {
      info = { run: id, first: Infinity, last: -Infinity };
      runs.set(id, info);
    }
    return info;
  };
  for (const r of firstRows) {
    const info = get(r);
    if (info) info.first = Math.min(info.first, r._time as number);
  }
  for (const r of lastRows) {
    const info = get(r);
    if (info) info.last = Math.max(info.last, r._time as number);
  }
  for (const info of runs.values()) {
    if (!Number.isFinite(info.first)) info.first = info.last;
    if (!Number.isFinite(info.last)) info.last = info.first;
  }
  return [...runs.values()]
    .filter((r) => Number.isFinite(r.last))
    .sort((a, b) => b.last - a.last || b.run.localeCompare(a.run));
}

/** URL de Grafana: la de config.json o, si viene vacía, el puerto 3001 de la misma máquina. */
export function grafanaBase(configured: string | undefined, loc: { protocol: string; hostname: string }): string {
  const c = (configured ?? "").trim();
  return c ? c.replace(/\/$/, "") : `${loc.protocol}//${loc.hostname}:3001`;
}

/** Link a Grafana con el mismo rango (from/to en ms; en vivo, to=now para que siga refrescando). */
export function grafanaLink(base: string, t0: number, t1: number, live: boolean): string {
  const to = live ? "now" : String(Math.ceil(t1));
  return `${base.replace(/\/$/, "")}/d/${GRAFANA_DASHBOARD}?orgId=1&from=${Math.floor(t0)}&to=${to}`;
}
