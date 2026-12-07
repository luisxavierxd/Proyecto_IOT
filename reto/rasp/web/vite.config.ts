/// <reference types="vitest/config" />
import { resolve } from "node:path";
import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { simulador } from "./demo/simulador.ts";

// En desarrollo, Vite hace lo mismo que Caddy en producción (igual que en TelemetryStack): reenvía
// solo POST /api/v2/query a InfluxDB con el token del lado del servidor, /video/* al servicio de video
// de la Pi (GET, y POST solo en /video/captura) y sirve /config.json.
// Lee el .env del stack indicado por ENV_DIR (por defecto "..", o sea reto/rasp/.env).
// Con --mode demo (npm run demo) no hay proxy: demo/simulador.ts inventa los datos y el video.
// Con --mode pages (npm run build:pages) sale la misma demo como sitio estático para GitHub Pages.
export default defineConfig(({ mode }) => {
  const demo = mode === "demo";
  const env = loadEnv(mode, resolve(import.meta.dirname, process.env.ENV_DIR || ".."), "");
  const token = env.INFLUX_READ_TOKEN || env.INFLUX_TOKEN || "";
  // InfluxDB de la Pi: en la Pi es localhost:8087; desde la laptop, INFLUX_URL=http://<pi>:8087
  const influx = env.INFLUX_URL || "http://localhost:8087";
  // servicio de video (GoPro): en la Pi es localhost:8090; desde la laptop, VIDEO_URL=http://<pi>:8090
  const video = env.VIDEO_URL || "http://localhost:8090";

  const config: Plugin = {
    name: "ductobot-config",
    configureServer(server) {
      server.middlewares.use("/config.json", (_req, res) => {
        res.setHeader("Content-Type", "application/json");
        res.setHeader("Cache-Control", "no-store");
        res.end(
          JSON.stringify({
            org: env.INFLUX_ORG || "ductobot",
            bucket: env.INFLUX_BUCKET || "ductobot",
            grafanaUrl: env.GRAFANA_URL || "",
          }),
        );
      });
    },
  };

  // --mode pages (npm run build:pages): demo estática para GitHub Pages; demo/sw.ts sale como sw.js
  const pages = mode === "pages";

  return {
    base: "./",
    plugins: [react(), demo ? simulador() : config],
    build: pages
      ? {
          outDir: "dist-pages",
          rollupOptions: {
            input: { index: resolve(import.meta.dirname, "index.html"), sw: resolve(import.meta.dirname, "demo/sw.ts") },
            output: { entryFileNames: (c) => (c.name === "sw" ? "sw.js" : "assets/[name]-[hash].js") },
          },
        }
      : undefined,
    server: {
      proxy: demo ? undefined : {
        "/api/v2/query": {
          target: influx,
          changeOrigin: true,
          configure(proxy) {
            proxy.on("proxyReq", (req) => {
              if (req.method !== "POST") req.destroy();
              req.setHeader("Authorization", `Token ${token}`);
            });
          },
        },
        "/video": {
          target: video,
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/video/, ""),
          configure(proxy) {
            proxy.on("proxyReq", (proxyReq, req) => {
              const m = req.method ?? "GET";
              const ok = m === "GET" || m === "HEAD" || (m === "POST" && proxyReq.path.split("?")[0] === "/captura");
              if (!ok) return void proxyReq.destroy();
              proxyReq.removeHeader("cookie");
            });
          },
        },
      },
    },
    test: {
      environment: "node",
      include: ["src/**/*.test.ts", "demo/**/*.test.ts"],
    },
  };
});
