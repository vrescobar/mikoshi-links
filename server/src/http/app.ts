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
import { secureHeaders } from "hono/secure-headers";
import type { Db } from "../../db";
import { registerPublicRoutes } from "./routes/public";
import { registerAdminRoutes } from "./routes/admin";
import { adminAccessLog } from "./logging";

export interface AppOptions {
  db: Db;
  /** Directorio del SPA compilado a servir (prod). En dev se omite (proxy Vite). */
  spaDir?: string;
  /** Bearer que protege /api/admin/*. Sin él, la admin API responde 503. */
  adminKey?: string;
}

export function createApp(opts: AppOptions): Hono {
  const app = new Hono();

  // Cabeceras de seguridad en TODA respuesta (API, RSS y SPA). CSP conservadora
  // para una SPA self-hosted: el bundle de Vite son ficheros propios (`'self'`);
  // `data:` cubre imágenes inline; `'unsafe-inline'` en estilos por los estilos
  // inyectados por los FX/CRT. HSTS asume TLS terminado en el reverse proxy.
  // `removePoweredBy` quita la pista de framework. Nada de esto afecta al
  // contrato (mismos cuerpos JSON/XML), sólo añade cabeceras.
  app.use(
    "*",
    secureHeaders({
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        baseUri: ["'self'"],
        imgSrc: ["'self'", "data:"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        scriptSrc: ["'self'"],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        formAction: ["'self'"],
      },
      strictTransportSecurity: "max-age=15552000; includeSubDomains",
      xFrameOptions: "DENY",
      xContentTypeOptions: "nosniff",
      referrerPolicy: "no-referrer",
      crossOriginResourcePolicy: "same-origin",
      removePoweredBy: true,
    }),
  );

  // Liveness — el healthcheck del contrato (mikoshi-extension.yaml).
  app.get("/api/health", (c) => c.json({ ok: true }));

  // API pública de lectura (feed por día, tags). Sin auth: es contenido público.
  registerPublicRoutes(app, opts.db);

  // Log de peticiones admin (status/ip/ms). Va el PRIMERO bajo /api/admin/* para
  // envolver el cap, el rate-limit y el guard Bearer y registrar el status final
  // (incl. 401/413/429). Sólo metadatos: nunca el Bearer ni el cuerpo.
  app.use("/api/admin/*", adminAccessLog());

  // Cap de tamaño de cuerpo para la escritura admin: los payloads son JSON pequeño
  // (un enlace + tags). Rechaza por Content-Length antes de parsear, como primera
  // línea anti-DoS (los caps por campo de Zod son la segunda).
  const MAX_ADMIN_BODY = 64 * 1024;
  app.use("/api/admin/*", async (c, next) => {
    const m = c.req.method;
    if (m === "POST" || m === "PATCH" || m === "PUT") {
      const len = Number.parseInt(c.req.header("content-length") ?? "0", 10);
      if (Number.isFinite(len) && len > MAX_ADMIN_BODY) {
        return c.json({ error: "payload too large" }, 413);
      }
    }
    return next();
  });

  // API de escritura, sólo para mikoshi (Bearer admin). Aislada bajo /api/admin.
  registerAdminRoutes(app, opts.db, opts.adminKey);

  // 404 explícito para cualquier /api/* no resuelto: evita que el catch-all del
  // SPA (abajo) devuelva index.html (200) para endpoints API inexistentes. Va
  // DESPUÉS de las rutas concretas (toman precedencia) y ANTES del fallback SPA.
  app.all("/api/*", (c) => c.json({ error: "not found" }, 404));

  // SPA: en producción el backend sirve el dist/ compilado. Cualquier ruta no
  // /api cae al index.html (enrutado en cliente).
  if (opts.spaDir) {
    app.use("/*", serveStatic({ root: opts.spaDir }));
    app.get("/*", serveStatic({ path: "index.html", root: opts.spaDir }));
  }

  return app;
}
