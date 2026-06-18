# Mikoshi Links

Clon minimalista de **Hacker News**, extensión **independiente** de
[Mikoshi](../mikoshi). Una **página por día** de noticias, **búsqueda difusa** y
**tags con color**. Sin usuarios (de momento): solo noticias. Lenguaje visual
heredado del ejemplo **NetFeed** de [`mikoshi-design`](../mikoshi-design)
(CRT, neón, glitch).

> Estado: **funcional** — persistencia + API pública/admin, skill de escritura,
> seed de dev y portada NetFeed completa (ver [`TASKS.md`](TASKS.md)). Despliegue
> en producción documentado en [`DEPLOYMENT.md`](DEPLOYMENT.md).

## Stack

- **Runtime / gestor**: [Bun](https://bun.sh)
- **Frontend**: Preact + Vite (CSS Modules + tokens vendorizados de mikoshi-design)
- **Backend**: Hono sobre `Bun.serve` (sirve la SPA + la API en el mismo puerto)
- **BD**: SQLite vía `bun:sqlite` (fichero propio, **independiente** de mikoshi)
- **Lenguaje**: TypeScript estricto
- **Búsqueda**: Fuse.js (cliente)

## Puesta en marcha

```bash
bun install

# Backend (API) en :7100
bun run dev:server

# En otra terminal: SPA con HMR (proxya /api → :7100)
bun run dev

# Producción (un único proceso sirve dist/ + API):
bun run build && SERVE_SPA=dist bun run start
```

Variables de entorno: copia `.env.example` a `.env`. La clave es
`MIKOSHI_LINKS_ADMIN_KEY` (Bearer que protege `/api/admin/*`). `HOST` fija la
interfaz de escucha (default `0.0.0.0`; en prod, una privada tras el proxy).

### Producción

Un único proceso Bun sirve `dist/` + API tras un reverse proxy (TLS en el proxy).
Despliegue **repetible** y operación en **[`DEPLOYMENT.md`](DEPLOYMENT.md)**; el
re-despliegue es `scripts/deploy-remote.sh <user@host>`. Los pasos con privilegios
(DNS, proxy, linger) están documentados en [`DEPLOYMENT.md`](DEPLOYMENT.md), Parte B.

## Arquitectura (resumen)

```
Navegador ──GET /api/* (público)──▶ Hono (:7100) ──▶ SQLite propio (data/links.sqlite)
                                          ▲
mikoshi ──Bearer admin──▶ POST/PATCH/DELETE /api/admin/* ──┘
   (vía el skill bundleado mikoshi/skills/links, importado por ext-install)
```

mikoshi **escribe** noticias mediante el skill bundleado, que llama a la admin
API por Bearer. **mikoshi-links nunca importa ni accede a mikoshi** (dependencia
unidireccional). Detalle completo en [`ARCHITECTURE.md`](ARCHITECTURE.md).

## Proyectos relacionados (paths)

| Proyecto | Path | Rol |
|---|---|---|
| Mikoshi (core) | `~/projects/mikoshi` | Agente WhatsApp; importa el skill y escribe aquí. |
| Mikoshi Stack | `~/projects/mikoshi-stack` | Deploy. Registra esta extensión (`stack.yaml`). |
| Mikoshi Design | `~/projects/mikoshi-design` | Sistema de diseño; origen de NetFeed y los tokens. |
| Mikoshi Tasks | `~/projects/mikoshi-tasks` | Extensión gemela usada como plantilla de referencia. |

## Documentación

- [`ARCHITECTURE.md`](ARCHITECTURE.md) — diseño, boundary, modelo de datos, API.
- [`DEPLOYMENT.md`](DEPLOYMENT.md) — despliegue en producción (repetible) + operación.
- [`TASKS.md`](TASKS.md) — backlog de implementación por épicas.
- [`CLAUDE.md`](CLAUDE.md) — guía para agentes que trabajen en este repo.
- [`CHANGELOG.md`](CHANGELOG.md) — historial.
