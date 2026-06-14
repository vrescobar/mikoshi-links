# TASKS — Mikoshi Links

Backlog de implementación. El **scaffolding (épica A)** está hecho; el resto
arranca tras el visto bueno. Marca `[x]` al completar.

Leyenda: 🟢 listo · 🟡 stub/parcial · ⚪ pendiente.

---

## Épica A — Scaffolding 🟢 (hecho)

- [x] Estructura del proyecto (Bun + Preact + Vite + Hono + SQLite + TS).
- [x] Config: `package.json`, `tsconfig*`, `vite.config.ts`, `bunfig.toml`,
      `eslint.config.js`, `.gitignore`, `.dockerignore`, `.env.example`.
- [x] `Containerfile` (multi-stage, puerto 7100, `/data`).
- [x] `mikoshi-extension.yaml` (slug `links`, skill, admin secret, `consent: none`).
- [x] Migración `001_init.sql` (links, tags, link_tags) + runner.
- [x] Backend: health real + rutas públicas/admin como stubs + guard Bearer fail-closed.
- [x] SPA: tokens/fx vendorizados, NetFeed adaptado, FX (CRT/neón/glitch/grano), api + fuzzy.
- [x] Skill bundleado `mikoshi/skills/links` (SKILL.md + lib.ts + run.ts, stubs).
- [x] Smoke tests del backend (health, migración, guard admin).
- [x] Registro en `~/projects/mikoshi-stack/stack.yaml`.

---

## Épica B — API pública de lectura 🟢 (hecho)

- [x] `GET /api/days` — días distintos con noticias (DESC).
- [x] `GET /api/links?day=` — noticias del día + tags resueltos (join `link_tags`),
      orden `sort_rank, created_at`. Sin `day` → día más reciente.
- [x] `GET /api/tags` — todos los tags (color/glifo).
- [x] Repositorio de lectura (queries parametrizadas, sin N+1 en los tags).
- [x] Tests de cada endpoint con BD sembrada.

## Épica C — API admin de escritura (Bearer) 🟢 (hecho)

- [x] `GET /api/admin/tags` — para que mikoshi reutilice categorías existentes.
- [x] `POST /api/admin/tags` — `{ label, color, glyph? }`; valida hex; UNIQUE por label.
- [x] `POST /api/admin/links` — `{ title, url, day?, summary?, tags? }`; deriva
      `domain` de `url`; `day` por defecto hoy (UTC); upsert de tags por label.
- [x] `PATCH /api/admin/links/:id` — edición parcial.
- [x] `DELETE /api/admin/links/:id` — borra (cascade).
- [x] Validación Zod (`@hono/zod-validator`) + envelope de error consistente.
- [x] Tests: auth (401/503), validación, creación con tags nuevos/reutilizados.

## Épica D — Portada NetFeed (Preact) 🟢 (hecho)

- [x] Carga del día + estado de carga/error/vacío (base ya en el stub).
- [x] Navegación entre días `◂ / ▸` + atajo de teclado (◂▸/h l, / busca, esc limpia).
- [x] Búsqueda difusa con foco por `/` (Fuse ya cableado).
- [x] Chips de tag con su color; filtro por tag al hacer click (toolbar + en fila).
- [x] FX al máximo (sin escatimar): brackets HUD, glitch aleatorio por fila,
      cascade en entrada, scanlines, banda de refresco, grano, neón con letras
      fundidas. (`components/fx/*` completados contra los originales de mikoshi-design.)
- [x] Responsive (≤560px) + accesibilidad (teclado end-to-end, prefers-reduced-motion).

## Épica E — Skill `links` (write-path) 🟢 (hecho)

- [x] `list_tags` — GET `/api/admin/tags`, normaliza salida para el LLM.
- [x] `list_recent_links` — contexto anti-duplicados.
- [x] `post_link` — POST `/api/admin/links`; reutiliza tags por label, crea con color si nuevo.
- [x] Tests in-process de `lib.ts` (mock fetch).
- [x] `scripts/probe-links.ts` local (patrón `probe-mikoshi-tracker-circle.ts`).

## Épica F — Datos / seed / migración futura 🟡 (seed hecho)

- [x] Seed de desarrollo (algunas noticias + tags de ejemplo) tras un flag.
- [ ] (futuro) FTS5 + `GET /api/search` cross-día si el corpus crece.

## Épica G — Despliegue ⚪ (mikoshi-stack, en la Jetson)

- [ ] `~/.config/mikoshi-stack/env.d/links.env` con `MIKOSHI_LINKS_ADMIN_KEY` (`openssl rand -hex 32`).
- [ ] `~/data/mikoshi-stack/links/` (volumen de estado).
- [ ] `bun scripts/deploy.ts --only links --dry-run` y luego real.
- [ ] Healthcheck verde (`/api/health`) + extensión registrada en mikoshi.

> **Despliegue remoto independiente (host prestado `links.example.com`)**: hecho
> aparte del flujo mikoshi-stack, como **un solo proceso Bun bajo `systemd --user`** tras Nginx
> Proxy Manager. Runbook repetible en [`DEPLOYMENT.md`](DEPLOYMENT.md); handoff de los pasos
> root en [`deploy/HANDOFF-luis.md`](deploy/HANDOFF-luis.md). Estado: app desplegada y
> verificada en el host; pendientes los pasos de `luis` (DNS/NPM/linger) y la instalación de la
> extensión en mikoshi (esta épica G) para el end-to-end.

---

## Lado mikoshi (en `~/projects/mikoshi`, durante el wiring/deploy)

- [x] Secretos `mikoshi_links_admin_key` y `mikoshi_links_api_url` en el `SecretStore` (scope
      global/system) + declarados en `config/secrets.yaml`. (Para el despliegue remoto.)
- [x] (deploy) `ext-install` importó `mikoshi/skills/links` vía `managed: external` en
      `stack.yaml` (tag `v0.1.0`); skill cargado tras reinicio de mikoshi. Admin key verificada
      (sha256) contra el `.env` del host.
- [ ] `scripts/probe-mikoshi-links.ts` para probar el skill end-to-end (cuando el HTTPS remoto
      esté vivo).
