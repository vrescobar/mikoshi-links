# Arquitectura — Mikoshi Links

## Propósito

Tablero de noticias estilo Hacker News, **una página por día**, con búsqueda
difusa y tags coloreados. Es una **extensión independiente** de Mikoshi: BD
propia, despliegue propio, sin acoplamiento de código con mikoshi.

## Principio rector: boundary unidireccional

```
                 importa el skill (ext-install)
   ┌─────────────────────────────────────────────────┐
   │                                                   ▼
mikoshi  ──Bearer (MIKOSHI_LINKS_ADMIN_KEY)──▶  /api/admin/*  (mikoshi-links)
(~/projects/mikoshi)                                  │
                                                      ▼
                                            SQLite propio (data/links.sqlite)
   ▲                                                  │
   └──────────  GET /api/* (público, sin auth)  ◀─────┘  (navegador)
```

- **mikoshi escribe** noticias y tags a través del **skill bundleado**
  `mikoshi/skills/links` (ver abajo), que llama a la **admin API** por Bearer.
- **mikoshi-links NUNCA** importa, llama ni lee nada de mikoshi: no conoce su
  BD (`state.db`), ni sus APIs, ni sus secretos. La única superficie que mikoshi
  toca es HTTP `/api/admin/*` con la admin key.
- El navegador sólo ve la **API pública de lectura** (`/api/*`), sin auth (es
  contenido público) y la SPA.

Este es el mismo patrón que `~/projects/mikoshi-tasks` y `~/projects/mikoshi-tracker`
(ver `~/projects/mikoshi/src/api/mutations/helpers/trackerAdminClient.ts` para el
lado mikoshi del patrón hermano).

## Capas

### Backend (`server/`)
- `index.ts` — bootstrap `Bun.serve` + Hono. Fail-fast en prod si falta la admin key.
- `db.ts` — singleton `bun:sqlite`, WAL + foreign_keys, aplica migraciones al importar.
- `migrations/NNN_*.sql` — DDL numerado, aplicado en orden por `src/persistence/migrate.ts`.
- `src/http/app.ts` — factory Hono: monta health, rutas públicas, rutas admin, SPA estática.
- `src/http/routes/public.ts` — lectura sin auth (feed por día, tags).
- `src/http/routes/admin.ts` — escritura con Bearer (crear/editar/borrar; leer tags).
- `src/domain/entities.ts` — tipos de dominio (Link, Tag, FeedDay).

### Frontend (`src/`)
- `main.tsx` / `app/App.tsx` — arranque de la SPA Preact.
- `features/feed/NetFeed.tsx` — la portada (feed diario), adaptada de NetFeed.
- `components/fx/*` — efectos visuales portados de mikoshi-design (CRT, neón, glitch, grano).
- `styles/theme.tokens.css`, `styles/fx.css` — **vendorizados** de mikoshi-design.
- `lib/api.ts` — cliente tipado de la API pública (único punto de fetch).
- `lib/fuzzy.ts` — búsqueda difusa con Fuse.js.

## Modelo de datos (`server/migrations/001_init.sql`)

- **`links`** — `id`, `title`, `url`, `domain` (derivado de url), `day`
  (`YYYY-MM-DD`, eje de la paginación), `summary?`, `sort_rank`, `created_at`,
  `updated_at`. Índice por `(day DESC, sort_rank, created_at)`.
- **`tags`** — `id`, `label` (UNIQUE, COLLATE NOCASE), `color` (hex), `glyph?`,
  `created_at`. Tags **libres con color propio**; mikoshi reutiliza categorías
  previas leyendo `GET /api/admin/tags` antes de crear una nueva.
- **`link_tags`** — N:M `(link_id, tag_id)`, FKs con `ON DELETE CASCADE`.

Decisión de producto: **sin** puntos ni comentarios (no hay usuarios). Se
conserva todo el lenguaje visual de NetFeed salvo esas dos columnas.

Feed de **sólo texto/metadatos por contrato**: no hay columna de imagen, thumbnail
ni preview, y `createLinkSchema` (Zod) sólo admite `title/url/day/summary/sortRank/tags`.
mikoshi envía exactamente eso — nunca el `jpegThumbnail` base64 del link-preview de
WhatsApp (ése se queda archivado en su lado, en `messages.raw_json`, y no se propaga
aquí). Si algún día se quisiera mostrar una imagen en la vista de detalle, es un
cambio **explícito** de esquema + payload, no algo que el sync vaya a traer solo.

## API

### Pública (sin auth) — la consume la SPA
- `GET /api/health` → `{ ok: true }`
- `GET /api/days` → `string[]` de días con noticias (desc)
- `GET /api/links?day=YYYY-MM-DD` → `{ day, links: LinkWithTags[] }` (día más reciente si se omite)
- `GET /api/tags` → `Tag[]`

### Admin (Bearer `MIKOSHI_LINKS_ADMIN_KEY`) — sólo mikoshi
- `GET /api/admin/tags` → tags existentes (para reutilizar categorías)
- `POST /api/admin/tags` → crea tag `{ label, color, glyph? }`
- `POST /api/admin/links` → crea noticia `{ title, url, day?, summary?, tags? }`
- `PATCH /api/admin/links/:id` → edita
- `DELETE /api/admin/links/:id` → borra (cascade en `link_tags`)

Guard fail-closed: sin admin key configurada, `/api/admin/*` responde `503`;
Bearer incorrecto → `401`.

## Modelo de seguridad / exposición

- **Cabeceras de hardening** en toda respuesta (`server/src/http/app.ts`,
  `secureHeaders`): CSP (`frame-ancestors 'none'`, `object-src 'none'`), HSTS,
  `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy: no-referrer`; sin
  `X-Powered-By`.
- **Admin** (`server/src/http/routes/admin.ts` + `security.ts`): comparación de la
  key **timing-safe** (`safeEqual`) y **rate-limit** por IP (20/min) montado antes
  del guard (frena la fuerza bruta). Sigue siendo alcanzable por internet (mikoshi
  escribe desde el Jetson); defensa en profundidad opcional = allowlist de IP en el
  proxy (ver `DEPLOYMENT.md`, Parte B).
- **Sólo texto/metadatos**: los endpoints públicos exponen exactamente los campos de
  `LinkWithTags`/`Tag`; **`url_canon` (de-dup interno) nunca se serializa**, ni
  thumbnails/binarios (no existen aquí — ver nota del modelo de datos arriba).
- **Rutas API desconocidas** → `404` JSON (no caen al `index.html` del SPA).
- **Auditoría**: suite e2e read-only `server/tests/e2e-security.test.ts` (gated por
  `MIKOSHI_LINKS_E2E_URL`; `bun run test:e2e[:local]`) que verifica todo lo anterior
  contra el deploy real o un server local en modo producción. Unit del hardening en
  `server/tests/security.test.ts`; guardia de boundary en `server/tests/boundary.test.ts`.

> Esta suite (`server/tests/{security,e2e-security,boundary}.test.ts` +
> `scripts/e2e-local.sh`) es la **implementación de referencia push-only** citada por
> `mikoshi/docs/design/extensions-platform.md` § "Auditoría de seguridad de la
> extensión". Otras extensiones push-only deberían copiar este patrón.

## Skill bundleado (`mikoshi/skills/links/`)

Es el contrato de la plataforma: `mikoshi-extension.yaml` lo declara, y
`ext-install` (vía `mikoshi-stack/scripts/deploy.ts`) lo importa en mikoshi.

- `SKILL.md` — frontmatter con tools (`list_tags`, `list_recent_links`,
  `post_link`), secretos (`MIKOSHI_LINKS_ADMIN_KEY`, `MIKOSHI_LINKS_API_URL`),
  runner subprocess con `network: restricted-egress` a `:7100`.
- `lib.ts` — cliente admin fetch (reutilizable, importable por tests).
- `run.ts` — shim stdin/stdout.

## Despliegue (`~/projects/mikoshi-stack`)

Registrado en `stack.yaml` como extensión `links`, puerto **7100**,
`exposure: public`, `target: local` (Jetson hoy; `render` más adelante). El
`Containerfile` multi-stage produce una imagen Bun que sirve `dist/` + API en
`:7100`, con el estado en el volumen `/data`. El secreto vive en
`~/.config/mikoshi-stack/env.d/links.env`. Detalle del contrato:
`~/projects/mikoshi-stack/docs/contract-summary.md` y
`~/projects/mikoshi/src/extensions/manifest.ts`.
