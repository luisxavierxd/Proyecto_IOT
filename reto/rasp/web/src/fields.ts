// Etiquetas y unidades de cada campo que escribe el receptor. Claves "measurement:campo".

export interface FieldInfo {
  label: string;
  unit: string;
  digits: number;
}

export const FIELDS: Record<string, FieldInfo> = {
  "telemetria:distancia_m": { label: "Distancia", unit: "m", digits: 2 },
  "telemetria:velocidad_ms": { label: "Velocidad", unit: "m/s", digits: 2 },
  "telemetria:rumbo_deg": { label: "Rumbo", unit: "°", digits: 0 },
  "telemetria:tds_ppm": { label: "TDS", unit: "ppm", digits: 0 },
  "telemetria:alarma": { label: "Alarma", unit: "", digits: 0 },
  "telemetria:boya_ok": { label: "Boya OK", unit: "", digits: 0 },
  "telemetria:rssi_dbm": { label: "RSSI de la boya", unit: "dBm", digits: 0 },
  "telemetria:perdidas_pct": { label: "Pérdidas", unit: "%", digits: 1 },
  "telemetria:seq": { label: "Secuencia", unit: "", digits: 0 },
  "telemetria:simulado": { label: "Sensores simulados", unit: "", digits: 0 },
  "estado_pi:temp_cpu": { label: "Temp. CPU Pi", unit: "°C", digits: 1 },
  "estado_pi:fps_inferencia": { label: "FPS inferencia", unit: "fps", digits: 1 },
  "estado_pi:detecciones": { label: "Detecciones", unit: "", digits: 0 },
  "estado_pi:internet": { label: "Internet", unit: "", digits: 0 },
  "estado_pi:tailscale": { label: "Tailscale", unit: "", digits: 0 },
  "estado_pi:gopro": { label: "GoPro", unit: "", digits: 0 },
  "estado_pi:coral": { label: "Coral", unit: "", digits: 0 },
};

export function fieldInfo(key: string): FieldInfo {
  return FIELDS[key] ?? { label: key.split(":")[1] ?? key, unit: "", digits: 2 };
}

export function fmt(v: number, digits: number, signed = false) {
  if (!Number.isFinite(v)) return "–";
  if (Math.abs(v) < 0.5 * 10 ** -digits) v = 0; // evita "−0.0"
  const s = v.toFixed(digits);
  return signed && v > 0 ? `+${s}` : s.replace("-", "−");
}

/** Valor formateado según el mapa de campos. */
export function fmtField(key: string, v: number) {
  return fmt(v, fieldInfo(key).digits);
}

/** Hora local hh:mm:ss de un instante en ms. */
export function fmtClock(ms: number): string {
  if (!Number.isFinite(ms)) return "–";
  return new Date(ms).toLocaleTimeString("es-MX", { hour12: false });
}

/** «hace 4 s», «hace 3 min». */
export function fmtAge(seconds: number): string {
  if (!Number.isFinite(seconds)) return "sin datos";
  const s = Math.max(0, seconds);
  if (s < 10) return `hace ${s.toFixed(1)} s`;
  if (s < 120) return `hace ${Math.round(s)} s`;
  if (s < 7200) return `hace ${Math.round(s / 60)} min`;
  return `hace ${Math.round(s / 3600)} h`;
}
