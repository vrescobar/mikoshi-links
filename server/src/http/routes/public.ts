// API pública de LECTURA (sin auth) — la consume la SPA.
//
// Contrato (cuerpos = STUB; implementación en TASKS.md, épica B):
//   GET /api/days            → string[] de días con noticias, desc.
//                              p.ej. ["2026-06-14","2026-06-13"]
//   GET /api/links?day=YYYY-MM-DD
//                            → { day, links: LinkWithTags[] } (orden sort_rank).
//                              Sin `day` → el día más reciente con contenido.
//   GET /api/tags            → Tag[] (paleta completa, para chips de color).
//
// La búsqueda difusa (fuzzy) NO vive aquí: es cliente (Fuse.js sobre el set del
// día). Si en el futuro el corpus crece, se añade FTS5 server-side (ver TASKS).
import type { Hono } from "hono";
import type { Db } from "../../../db";

export function registerPublicRoutes(app: Hono, _db: Db): void {
  // TODO(impl): listar días distintos con noticias.
  app.get("/api/days", (c) => c.json({ todo: "GET /api/days", days: [] as string[] }));

  // TODO(impl): noticias del día (+ tags resueltos vía link_tags).
  app.get("/api/links", (c) => {
    const day = c.req.query("day") ?? null;
    return c.json({ todo: "GET /api/links", day, links: [] as unknown[] });
  });

  // TODO(impl): devolver todos los tags con color/glifo.
  app.get("/api/tags", (c) => c.json({ todo: "GET /api/tags", tags: [] as unknown[] }));
}
