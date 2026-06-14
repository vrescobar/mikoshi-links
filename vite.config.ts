import { defineConfig } from "vite";
import preact from "@preact/preset-vite";

// SPA Preact. El preset de Preact ya aliasa `react`/`react-dom` a
// `preact/compat`, así que los componentes FX portados desde
// ~/projects/mikoshi-design (escritos para React 19) compilan sin tocarse.
//
// En `dev`, el backend Bun (server/index.ts) corre aparte en :7100 y Vite
// proxya `/api` hacia él. En producción NO hay Vite: el backend sirve el
// `dist/` compilado y la API en el mismo puerto (ver Containerfile).
export default defineConfig({
  plugins: [preact()],
  server: {
    // host:true para poder abrirlo desde otra máquina (p. ej. jetson:5173).
    host: true,
    // Dev sólo (en prod NO hay Vite): permite cualquier hostname del LAN
    // (jetson, *.local, tailscale…) — Vite 6 bloquea hosts desconocidos.
    allowedHosts: true,
    proxy: {
      "/api": process.env.VITE_API_PROXY ?? "http://localhost:7100",
      // El feed RSS lo sirve el backend; proxyalo también en dev.
      "/feed.xml": process.env.VITE_API_PROXY ?? "http://localhost:7100",
    },
  },
});
