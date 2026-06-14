// Factory de la app Hono. Monta:
//   - /api/health           → liveness (real, ya funciona)
//   - /api/*  (público)     → lectura del feed/tags (sin auth) — stubs
//   - /api/admin/* (Bearer) → escritura desde mikoshi — stubs
//   - SPA estática (prod)   → sirve dist/ si se pasa spaDir
//
// Los handlers de feed/tags/admin son STUBS comentados: el contrato está
// fijado, la lógica llega en la fase de implementación (ver TASKS.md).
import { Hono } from "hono";
import { serveStatic } from "hono/bun";
import type { Db } from "../../db";
import { registerPublicRoutes } from "./routes/public";
import { registerAdminRoutes } from "./routes/admin";

export interface AppOptions {
  db: Db;
  /** Directorio del SPA compilado a servir (prod). En dev se omite (proxy Vite). */
  spaDir?: string;
  /** Bearer que protege /api/admin/*. Sin él, la admin API responde 503. */
  adminKey?: string;
}

export function createApp(opts: AppOptions): Hono {
  const app = new Hono();

  // Liveness — el healthcheck del contrato (mikoshi-extension.yaml).
  app.get("/api/health", (c) => c.json({ ok: true }));

  // API pública de lectura (feed por día, tags). Sin auth: es contenido público.
  registerPublicRoutes(app, opts.db);

  // API de escritura, sólo para mikoshi (Bearer admin). Aislada bajo /api/admin.
  registerAdminRoutes(app, opts.db, opts.adminKey);

  // SPA: en producción el backend sirve el dist/ compilado. Cualquier ruta no
  // /api cae al index.html (enrutado en cliente).
  if (opts.spaDir) {
    app.use("/*", serveStatic({ root: opts.spaDir }));
    app.get("/*", serveStatic({ path: "index.html", root: opts.spaDir }));
  }

  return app;
}
