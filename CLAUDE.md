# CLAUDE.md — Mikoshi Links

Guía para agentes (Claude Code) que trabajen en este repo. Léela antes de tocar
nada.

## Qué es

Extensión **independiente** de Mikoshi: un clon minimalista de Hacker News (una
página por día, fuzzy-search, tags con color). Stack: **Bun + Preact + Hono +
SQLite + TypeScript**. Inspiración visual: NetFeed de `~/projects/mikoshi-design`.

## Regla de oro: el boundary es sagrado

- **mikoshi-links NUNCA importa, llama ni lee nada de mikoshi.** Ni su BD
  (`~/projects/mikoshi/data/state.db`), ni sus APIs, ni sus secretos. Si crees
  necesitar algo de mikoshi, estás haciéndolo mal.
- mikoshi escribe **hacia** aquí, sólo por `/api/admin/*` con Bearer
  (`MIKOSHI_LINKS_ADMIN_KEY`), a través del skill bundleado `mikoshi/skills/links`.
- La BD es **propia e independiente** (`data/links.sqlite`).

## Comandos

```bash
bun install
bun run dev          # SPA (Vite, HMR) — proxya /api → :7100
bun run dev:server   # backend Hono en :7100
bun run build        # tsc -b && vite build → dist/
bun run start        # producción: sirve dist/ + API (un proceso)
bun run lint
bun run test         # tests del backend (bun test ./server)
```

Puerto: **7100** (coincide en `mikoshi-extension.yaml`, `Containerfile`,
`vite.config.ts` proxy y `~/projects/mikoshi-stack/stack.yaml`). Si lo cambias,
cámbialo en los cuatro sitios.

## Convenciones

- **TypeScript estricto.** Sin `any` salvo casos justificados y comentados.
- **La SPA nunca hace `fetch` suelto**: todo va por `src/lib/api.ts`.
- **La escritura sólo existe en el backend admin** y en el skill; el navegador
  no tiene credenciales.
- **Tokens de diseño**: usa las CSS vars de `src/styles/theme.tokens.css`. No
  hard-codees hex en componentes. Para re-sincronizar tokens/fx desde
  mikoshi-design, recopia el fichero y vuelve a anteponer la cabecera de procedencia.
- **Animaciones**: reutiliza los verbos COLD BOOT de `src/styles/fx.css` con el
  escape `global(...)` en CSS Modules. Respeta `prefers-reduced-motion`.
- **Migraciones**: añade `server/migrations/NNN_*.sql` (numerado, idempotente).
  Nunca edites una migración ya aplicada.

## Al completar una tarea

1. `bun run build` y `bun run test` en verde.
2. Si tocaste el contrato (puerto, manifiesto, skill), valida que
   `mikoshi-extension.yaml` sigue parseando con el schema de
   `~/projects/mikoshi/src/extensions/manifest.ts` y que `stack.yaml` sigue
   válido (`~/projects/mikoshi-stack/scripts/lib/stackConfig.ts`).
3. Mikoshi NO necesita reiniciarse por cambios aquí salvo que se re-instale la
   extensión (deploy). Avisa a Víctor por DM si el cambio es relevante (ver
   convención en `~/projects/mikoshi/CLAUDE.md`).

## Estado actual

**Scaffolding.** Los handlers de API, la lógica del skill y el feed rico son
**stubs comentados** (`TODO(impl)`). El plan de implementación está en
[`TASKS.md`](TASKS.md).
