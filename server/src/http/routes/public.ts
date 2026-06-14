// API pública de LECTURA (sin auth) — la consume la SPA.
//
//   GET /api/days            → { days: string[] }  (desc) p.ej. ["2026-06-14",…]
//   GET /api/links?day=YYYY-MM-DD
//                            → { day, links: LinkWithTags[] } (orden sort_rank).
//                              Sin `day` → el día más reciente con contenido.
//   GET /api/links/all       → { links: LinkWithTags[] } (TODOS los días) — la
//                              búsqueda fuzzy global del cliente (palette Ctrl+K).
//   GET /api/tags            → { tags: Tag[] } (paleta completa, para chips).
//   GET /api/stats           → { links: number, days: number } (boot sequence).
//
// La búsqueda difusa (fuzzy) se hace en cliente (Fuse.js). El filtro del día usa
// el set del día; la palette Ctrl+K usa /api/links/all (toda la BD).
import type { Hono } from "hono";
import type { Db } from "../../../db";
import { listDays, getFeed, listAllLinks, countStats } from "../../persistence/linksRepo";
import { listTags } from "../../persistence/tagsRepo";

export function registerPublicRoutes(app: Hono, db: Db): void {
  app.get("/api/days", (c) => c.json({ days: listDays(db) }));

  // Nota: registrar /api/links/all ANTES de /api/links no es necesario en Hono
  // (rutas exactas distintas), pero se deja explícito por claridad.
  app.get("/api/links/all", (c) => c.json({ links: listAllLinks(db) }));

  app.get("/api/links", (c) => {
    const day = c.req.query("day") ?? null;
    return c.json(getFeed(db, day));
  });

  app.get("/api/tags", (c) => c.json({ tags: listTags(db) }));

  app.get("/api/stats", (c) => c.json(countStats(db)));
}
