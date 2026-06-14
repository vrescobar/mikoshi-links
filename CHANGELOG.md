# Changelog

Formato: [Keep a Changelog](https://keepachangelog.com/). Versionado semántico.

## [Unreleased]

### Added
- **Scaffolding inicial (v0.1.0)** — proyecto Bun + Preact + Hono + SQLite + TS.
  - Backend: bootstrap Hono/`Bun.serve`, SQLite propio con migraciones,
    `/api/health` real, rutas públicas y admin como stubs, guard Bearer fail-closed.
  - Frontend: SPA Preact con tokens y verbos de animación vendorizados de
    `mikoshi-design`, portada NetFeed adaptada (sin puntos/comentarios),
    componentes FX (CRT, neón, glitch, grano), cliente API tipado y fuzzy-search.
  - Skill bundleado `mikoshi/skills/links` (write-path: `list_tags`,
    `list_recent_links`, `post_link`) — stubs con contrato fijado.
  - Manifiesto de extensión, `Containerfile`, docs (README/ARCHITECTURE/CLAUDE/TASKS).
  - Registrado en `~/projects/mikoshi-stack/stack.yaml` (extensión `links`, :7100).

> La lógica de features (handlers, skill, feed rico) llega tras el visto bueno;
> ver [`TASKS.md`](TASKS.md).
