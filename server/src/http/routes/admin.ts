// API de ESCRITURA — sólo para mikoshi. Protegida por Bearer (la admin key del
// contrato, MIKOSHI_LINKS_ADMIN_KEY). Es el ÚNICO camino para crear/editar
// noticias y tags. La SPA pública nunca la toca.
//
//   GET    /api/admin/tags          → { tags } — para reutilizar categorías.
//   POST   /api/admin/tags          → { tag } — crea tag { label, color, glyph? }.
//   POST   /api/admin/links         → { link } — crea noticia (deriva domain, day hoy).
//   PATCH  /api/admin/links/:id     → { link } — edición parcial.
//   DELETE /api/admin/links/:id     → { deleted: true }.
//
// El `domain` se deriva de `url` en servidor; `day` por defecto = hoy (UTC);
// los tags se upsertan por label (reutiliza el existente case-insensitive).
import type { Hono } from "hono";
import type { Db } from "../../../db";
import { listTags, createTag, getTagByLabel } from "../../persistence/tagsRepo";
import { createLink, updateLink, deleteLink } from "../../persistence/linksRepo";
import { validateJson } from "../validate";
import { createTagSchema, createLinkSchema, updateLinkSchema } from "../schemas";
import { safeEqual, rateLimit } from "../security";

export function registerAdminRoutes(app: Hono, db: Db, adminKey?: string): void {
  // Rate-limit por IP ANTES del guard Bearer: frena la fuerza bruta del token
  // (los intentos fallidos también cuentan). Por proceso/in-memory; basta con un
  // único proceso Bun en producción.
  app.use("/api/admin/*", rateLimit({ windowMs: 60_000, max: 20 }));

  // Guard de autenticación: todo /api/admin/* exige `Authorization: Bearer <key>`.
  // Sin admin key configurada, la superficie se desactiva (503) en vez de quedar
  // abierta — fail-closed. La comparación es timing-safe (no filtra por timing).
  app.use("/api/admin/*", async (c, next) => {
    if (!adminKey) {
      return c.json({ error: "admin API deshabilitada (falta MIKOSHI_LINKS_ADMIN_KEY)" }, 503);
    }
    const header = c.req.header("authorization") ?? "";
    const token = header.replace(/^Bearer\s+/i, "");
    if (!safeEqual(token, adminKey)) {
      return c.json({ error: "unauthorized" }, 401);
    }
    await next();
  });

  // Lee tags existentes (mikoshi reutiliza categorías previas antes de crear).
  app.get("/api/admin/tags", (c) => c.json({ tags: listTags(db) }));

  // Crea un tag con color. UNIQUE por label (case-insensitive): si ya existe → 409.
  app.post("/api/admin/tags", validateJson(createTagSchema), (c) => {
    const body = c.req.valid("json");
    if (getTagByLabel(db, body.label)) {
      return c.json({ error: "tag ya existe", label: body.label }, 409);
    }
    return c.json({ tag: createTag(db, body) }, 201);
  });

  // Crea una noticia. Deriva domain de url, day por defecto hoy (UTC), upsert de
  // tags. De-dup idempotente por (url canónica, día): si ya existía, devuelve el
  // enlace existente con 200 (no 201) y no crea un duplicado — el cron nocturno
  // re-escanea 24h y puede re-postear la misma URL.
  app.post("/api/admin/links", validateJson(createLinkSchema), (c) => {
    const body = c.req.valid("json");
    const { link, created } = createLink(db, body);
    return c.json({ link }, created ? 201 : 200);
  });

  // Edición parcial de una noticia.
  app.patch("/api/admin/links/:id", validateJson(updateLinkSchema), (c) => {
    const id = c.req.param("id");
    const link = updateLink(db, id, c.req.valid("json"));
    if (!link) return c.json({ error: "not found", id }, 404);
    return c.json({ link });
  });

  // Borra una noticia (cascade en link_tags).
  app.delete("/api/admin/links/:id", (c) => {
    const id = c.req.param("id");
    if (!deleteLink(db, id)) return c.json({ error: "not found", id }, 404);
    return c.json({ deleted: true, id });
  });
}
