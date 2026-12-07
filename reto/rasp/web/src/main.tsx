import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App.tsx";
import { initTheme } from "./theme";

initTheme();

async function arrancar() {
  // demo de GitHub Pages: primero el service worker que simula la Pi
  if (import.meta.env.MODE === "pages") {
    const { iniciarDemoPages } = await import("./demoPages");
    await iniciarDemoPages();
  }
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

arrancar().catch((e) => {
  document.getElementById("root")!.textContent = `No se pudo iniciar la demo: ${e instanceof Error ? e.message : String(e)}`;
});
