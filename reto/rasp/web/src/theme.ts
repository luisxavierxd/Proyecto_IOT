// Tema del dashboard: "Pits" (oscuro) o "Día" (claro), como en el dashboard de Elyos. Los colores
// viven en index.css como variables; aquí se leen para lo que no es CSS (uPlot) y se vuelven a leer
// al cambiar de tema.
import { useSyncExternalStore } from "react";

export type ThemeName = "dark" | "light";
export const THEME_LABEL: Record<ThemeName, string> = {
  dark: "Pits",
  light: "Día",
};

const KEY = "ductobot.theme";
const listeners = new Set<() => void>();

function root(): HTMLElement | null {
  return typeof document === "undefined" ? null : document.documentElement;
}

function systemTheme(): ThemeName {
  try {
    return matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
  } catch {
    return "dark";
  }
}

/** Elección guardada por el usuario (null = seguir al sistema). */
export function storedTheme(): ThemeName | null {
  try {
    const v = localStorage.getItem(KEY);
    return v === "dark" || v === "light" ? v : null;
  } catch {
    return null;
  }
}

export function activeTheme(): ThemeName {
  const t = root()?.dataset.theme;
  return t === "light" || t === "dark" ? t : systemTheme();
}

function apply(t: ThemeName) {
  const r = root();
  if (!r || r.dataset.theme === t) return;
  r.dataset.theme = t;
  listeners.forEach((f) => f());
}

/**
 * Al arrancar (main.tsx): ?tema=dia|pits en la URL, si no la elección guardada, si no
 * prefers-color-scheme; y seguir al sistema si cambia y no hay elección guardada.
 */
export function initTheme() {
  const q = typeof location === "undefined" ? null : new URLSearchParams(location.search).get("tema");
  const fromUrl: ThemeName | null = q === "dia" ? "light" : q === "pits" ? "dark" : null;
  apply(fromUrl ?? storedTheme() ?? systemTheme());
  try {
    matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => {
      if (!storedTheme()) apply(systemTheme());
    });
  } catch {
    /* navegador sin matchMedia */
  }
}

export function setTheme(t: ThemeName) {
  try {
    localStorage.setItem(KEY, t);
  } catch {
    /* modo privado: solo en esta pestaña */
  }
  apply(t);
}

export function onThemeChange(f: () => void): () => void {
  listeners.add(f);
  return () => listeners.delete(f);
}

/** Tema activo como estado de React (re-renderiza al cambiar). */
export function useTheme(): ThemeName {
  return useSyncExternalStore(onThemeChange, activeTheme, () => "dark");
}

/** Valor de una variable CSS del tema activo (p. ej. "--ink"). */
export function cssVar(name: string): string {
  const r = root();
  return r ? getComputedStyle(r).getPropertyValue(name).trim() : "";
}

/** Colores para uPlot, leídos de index.css. */
export function themeColors() {
  const v = cssVar;
  return {
    ink: v("--ink"),
    ink2: v("--ink-2"),
    paper: v("--paper"),
    accent: v("--accent"),
    grid: v("--chart-grid"),
    ok: v("--ok"),
    warn: v("--warn"),
    crit: v("--crit"),
    series: [1, 2, 3, 4, 5, 6].map((i) => v(`--series-${i}`)),
    leak: { camara: v("--leak-camara"), tds: v("--leak-tds"), manual: v("--leak-manual") },
  };
}
export type ThemeColors = ReturnType<typeof themeColors>;

let cache: { theme: ThemeName; colors: ThemeColors } | null = null;
function colorsSnapshot(): ThemeColors {
  const t = activeTheme();
  if (!cache || cache.theme !== t) cache = { theme: t, colors: themeColors() };
  return cache.colors;
}

/** Colores del tema activo como estado de React (objeto nuevo solo al cambiar de tema). */
export function useThemeColors(): ThemeColors {
  return useSyncExternalStore(onThemeChange, colorsSnapshot, colorsSnapshot);
}
