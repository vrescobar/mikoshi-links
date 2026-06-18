// API pública de LECTURA (sin auth) — la consume la SPA.
//
//   GET /api/days            → { days: string[] }  (desc) p.ej. ["2026-06-14",…]
//   GET /api/links?day=YYYY-MM-DD
//                            → { day, links: LinkWithTags[] } (orden sort_rank).
//                              Sin `day` → el día más reciente con contenido.
//   GET /api/links/all       → { links: LinkWithTags[] } (TODOS los días) — la
//                              búsqueda fuzzy global del cliente (palette Ctrl+K).
//   GET /api/links/:id       → { link: LinkWithTags } | 404 — ficha dedicada de
//                              un enlace (toda la metadata: fechas, resumen, tags).
//   GET /api/tags            → { tags: Tag[] } (paleta completa, para chips).
//   GET /api/stats           → { links: number, days: number } (boot sequence).
//
// La búsqueda difusa (fuzzy) se hace en cliente (Fuse.js). El filtro del día usa
// el set del día; la palette Ctrl+K usa /api/links/all (toda la BD).
import type { Hono } from "hono";
import type { Db } from "../../../db";
import { listDays, getFeed, listAllLinks, getLink, countStats } from "../../persistence/linksRepo";
import { listTags } from "../../persistence/tagsRepo";
import { buildRssXml, FEED_LIMIT } from "../feed";
import { listPhotos, fragmentXml } from "../fragments";

export function registerPublicRoutes(app: Hono, db: Db): void {
  app.get("/api/days", (c) => c.json({ days: listDays(db) }));

  // Nota: registrar /api/links/all ANTES de /api/links no es necesario en Hono
  // (rutas exactas distintas), pero se deja explícito por claridad.
  app.get("/api/links/all", (c) => c.json({ links: listAllLinks(db) }));

  // Ficha dedicada de un enlace. Va DESPUÉS de /api/links/all para que la ruta
  // estática gane al patrón :id (Hono prioriza estáticas, pero lo dejamos
  // explícito). 404 con cuerpo JSON si el id no existe.
  app.get("/api/links/:id", (c) => {
    const link = getLink(db, c.req.param("id"));
    if (!link) return c.json({ error: "not_found" }, 404);
    return c.json({ link });
  });

  app.get("/api/links", (c) => {
    const day = c.req.query("day") ?? null;
    return c.json(getFeed(db, day));
  });

  app.get("/api/tags", (c) => c.json({ tags: listTags(db) }));

  app.get("/api/stats", (c) => c.json(countStats(db)));

  // Easter egg: el manifiesto de "fragmentos" (las fotos de ~/photos). Sólo
  // nombres+ids — los BYTES van por /api/fragments/:id como datagrama ofuscado,
  // así inspeccionar la red no revela que son fotos. Ver server/src/http/fragments.ts.
  app.get("/api/fragments", (c) => c.json({ items: listPhotos() }));
  app.get("/api/fragments/:id", (c) => {
    const xml = fragmentXml(c.req.param("id"));
    if (!xml) return c.json({ error: "not_found" }, 404);
    return c.body(xml, 200, { "content-type": "application/xml; charset=utf-8" });
  });

  // Feed RSS 2.0 (los FEED_LIMIT enlaces más recientes). El origen público se
  // deduce de las cabeceras del proxy.
  app.get("/feed.xml", (c) => {
    const host =
      c.req.header("x-forwarded-host") ??
      c.req.header("host") ??
      process.env.PUBLIC_BASE_URL?.replace(/^https?:\/\//, "") ??
      "localhost:7100";
    const proto = c.req.header("x-forwarded-proto") ?? "https";
    const base = `${proto}://${host}`;
    const links = listAllLinks(db).slice(0, FEED_LIMIT);
    const xml = buildRssXml(links, base, new Date().toUTCString());
    return c.body(xml, 200, { "content-type": "application/rss+xml; charset=utf-8" });
  });
}
