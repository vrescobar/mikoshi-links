// API de ESCRITURA — sólo para mikoshi. Protegida por Bearer (la admin key del
// contrato, MIKOSHI_LINKS_ADMIN_KEY). Es el ÚNICO camino para crear/editar
// noticias y tags. La SPA pública nunca la toca.
//
// Contrato (cuerpos = STUB; implementación en TASKS.md, épica C):
//   GET    /api/admin/tags          → Tag[] — para que mikoshi LEA categorías
//                                      existentes antes de inventar una nueva.
//   POST   /api/admin/tags          → crea tag { label, color, glyph? }.
//   POST   /api/admin/links         → crea noticia { title, url, day?, tagIds?|tags? }.
//   PATCH  /api/admin/links/:id     → edita campos.
//   DELETE /api/admin/links/:id     → borra (cascade en link_tags).
//
// Validación con Zod (@hono/zod-validator) en la implementación. El `domain` se
// deriva de `url` en servidor; `day` por defecto = hoy (UTC).
import type { Hono } from "hono";
import type { Db } from "../../../db";

export function registerAdminRoutes(app: Hono, _db: Db, adminKey?: string): void {
  // Guard de autenticación: todo /api/admin/* exige `Authorization: Bearer <key>`.
  // Sin admin key configurada, la superficie se desactiva (503) en vez de quedar
  // abierta — fail-closed.
  app.use("/api/admin/*", async (c, next) => {
    if (!adminKey) {
      return c.json({ error: "admin API deshabilitada (falta MIKOSHI_LINKS_ADMIN_KEY)" }, 503);
    }
    const header = c.req.header("authorization") ?? "";
    const token = header.replace(/^Bearer\s+/i, "");
    if (token !== adminKey) {
      return c.json({ error: "unauthorized" }, 401);
    }
    await next();
  });

  // TODO(impl): leer tags existentes (mikoshi reutiliza categorías previas).
  app.get("/api/admin/tags", (c) => c.json({ todo: "GET /api/admin/tags", tags: [] as unknown[] }));

  // TODO(impl): crear tag con color.
  app.post("/api/admin/tags", (c) => c.json({ todo: "POST /api/admin/tags" }, 501));

  // TODO(impl): crear noticia (deriva domain de url, day por defecto hoy).
  app.post("/api/admin/links", (c) => c.json({ todo: "POST /api/admin/links" }, 501));

  // TODO(impl): editar noticia.
  app.patch("/api/admin/links/:id", (c) => c.json({ todo: "PATCH /api/admin/links/:id" }, 501));

  // TODO(impl): borrar noticia.
  app.delete("/api/admin/links/:id", (c) => c.json({ todo: "DELETE /api/admin/links/:id" }, 501));
}
