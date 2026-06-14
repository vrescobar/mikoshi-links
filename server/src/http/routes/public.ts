// API pública de LECTURA (sin auth) — la consume la SPA.
//
//   GET /api/days            → { days: string[] }  (desc) p.ej. ["2026-06-14",…]
//   GET /api/links?day=YYYY-MM-DD
//                            → { day, links: LinkWithTags[] } (orden sort_rank).
//                              Sin `day` → el día más reciente con contenido.
//   GET /api/tags            → { tags: Tag[] } (paleta completa, para chips).
//
// La búsqueda difusa (fuzzy) NO vive aquí: es cliente (Fuse.js sobre el set del
// día). Si en el futuro el corpus crece, se añade FTS5 server-side (ver TASKS).
import type { Hono } from "hono";
import type { Db } from "../../../db";
import { listDays, getFeed } from "../../persistence/linksRepo";
import { listTags } from "../../persistence/tagsRepo";

export function registerPublicRoutes(app: Hono, db: Db): void {
  app.get("/api/days", (c) => c.json({ days: listDays(db) }));

  app.get("/api/links", (c) => {
    const day = c.req.query("day") ?? null;
    return c.json(getFeed(db, day));
  });

  app.get("/api/tags", (c) => c.json({ tags: listTags(db) }));
}
