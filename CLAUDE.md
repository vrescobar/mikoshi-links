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
- **El feed no se lista a sí mismo**: los enlaces cuyo `domain` == dominio de
  `PUBLIC_BASE_URL` (el heartbeat diario que mikoshi autopublica) se OCULTAN en
  TODA lectura (`listAllLinks`/`listLinksByDay`/`listDays`/`latestDay`/`countStats`
  vía `selfFilter()` en `server/src/persistence/linksRepo.ts`, que lee
  `selfDomain()` de `server/src/config.ts`). No destructivo (las filas siguen en
  la BD) y no-op si `PUBLIC_BASE_URL` está vacía. La escritura NO cambia: la causa
  raíz (parar el heartbeat) es del cron de mikoshi, fuera del boundary.
- **Observabilidad de la escritura**: todo `/api/admin/*` se registra en JSON por
  `adminAccessLog()` (`server/src/http/logging.ts`, montado el primero bajo
  `/api/admin/*` en `app.ts`): `{evt,method,path,status,ip,ms}`, status final
  (incl. 401/413/429), sólo metadatos (nunca el Bearer ni el cuerpo).

## Al completar una tarea

1. `bun run build` y `bun run test` en verde.
2. Si tocaste el contrato (puerto, manifiesto, skill), valida que
   `mikoshi-extension.yaml` sigue parseando con el schema de
   `~/projects/mikoshi/src/extensions/manifest.ts` y que `stack.yaml` sigue
   válido (`~/projects/mikoshi-stack/scripts/lib/stackConfig.ts`).
3. Mikoshi NO necesita reiniciarse por cambios aquí salvo que se re-instale la
   extensión (deploy). Avisa a Víctor por DM si el cambio es relevante (ver
   convención en `~/projects/mikoshi/CLAUDE.md`).

## Despliegue

Producción = **un solo proceso Bun** sirviendo `dist/` + API tras un reverse
proxy (TLS en el proxy), bajo `systemd --user`. Procedimiento **repetible** y
operación en **[`DEPLOYMENT.md`](DEPLOYMENT.md)**; los pasos con privilegios
(DNS/proxy/linger) están en [`DEPLOYMENT.md`](DEPLOYMENT.md), Parte B. El destino
(`user@host`) y la URL pública viven en un `.env` local (gitignored); ver
`.env.example`. Re-deploy con
`scripts/deploy-remote.sh <user@host>`. La admin key **nunca** se commitea (vive
en el `.env` del host y en el SecretStore de mikoshi). Para apuntar mikoshi a
este despliegue, el skill usa el secreto system `mikoshi_links_api_url` (ver
DEPLOYMENT.md, Parte C).

## Estado actual

**Funcional.** Épicas B–F completas (persistencia + API pública/admin con Zod,
skill de escritura, seed de dev y portada NetFeed con FX). Pendiente: épica G
(deploy vía mikoshi-stack / ext-install) y activación del wiring remoto. El
backlog por épicas está en [`TASKS.md`](TASKS.md).

### NetFeed Shell — "la shell ES la web" (`src/features/shell/`)

La portada es un **fat-client tipo terminal cyberpunk**: el CRT es el monitor de
una sola máquina (boot dentro del tubo, encender=arrancar, apagar=pantalla
muerta) y **cada interacción es un comando**. Arquitectura, toda en
`src/features/shell/` y auditable:

- `types.ts` — Stream tipado, ViewIntent, Command, CmdCtx, Session, Vfs, HostEffects.
- `vfs.ts` — filesystem virtual montado desde `api.allLinks` con **overlay de
  mutación EN RAM** (`rm`/`patch`); ficheros con **nombre legible** (slug del
  título, no UUID): `/feed/<día>/<slug>.{md,json}`, más `/feed/README` y
  `/feed/all.md`, `/etc/*`, `/home/*` (incl. `~/.bash_history`). `pathOf(id)` da la
  ruta canónica y es la que la URL refleja como `?display=/feed/<día>/<slug>.md`.
  **Resolución sandbox ESTRICTA — la clave del diseño:**
  - `idAtPath(absPath)` — **estricto**: SOLO `pathToId.get(normalize(path))`; sin
    slug-en-cualquier-sitio ni prepend mágico. Acepta la forma feed-relativa
    `<día>/<slug>.md` del `?display=` (sólo si NO empieza por `/`). Todas las ops de
    filesystem (`ls`/`cat`/`stat`/`cd`/`tree`/`read`/`exists`) van por aquí, así
    `ls /2026-05-22/x.md` (sin `/feed`) → **error "No existe"**, no eco silencioso.
  - `resolveId(arg)` — **laxo pero sin barras**: id crudo, slug pelado o prefijo
    de uuid. **Rechaza cualquier arg con `/`** (eso es una ruta → `idAtPath`).
  - Helper `resolveArticle(ctx, arg)` en `commands.ts` enruta: si el arg parece
    ruta (`/`, `~`, `.`, contiene `/`) → `idAtPath` contra cwd; si no → `resolveId`.
    Lo usan `open`/`vi`/`rm`/`link`/`display <ruta>`/`article-loader`/`links`.
  - **Invariante SIN HUECOS**: todo hijo que `dirChildren` liste es `read()≠null`
    y `stat().type` válido (cubierto por el test del invariante en `tree('/')`).
- `kernel.ts` — tokenizer (comillas + `|`), parser de flags, ejecutor de pipelines.
  **Regla TAIL = pantalla**: si el stream FINAL de una tubería no lo consumió un
  sink, un `records`/`record` se **pinta en el viewport** (como `| display`) y un
  `text` va a la consola. Así `grep rust`, `article-index | filter --tag tool` o
  `article-loader <ruta>` SOLOS pintan la vista.
- `commands.ts` — registro de órdenes (añadir una = una entrada aquí). Notas de
  comportamiento Unix-fiel: `open <id|ruta>` emite `{record}` (lo pinta el tail o
  `| display`, nunca doble); **`display` carga SIEMPRE algo en el CRT** según la
  ruta — directorio del feed (`/feed`, `/feed/<día>`) → índice; artículo → ficha;
  **cualquier otro fichero** (`/etc/motd`, `all.md`, `rss.xml`, un `.json`) →
  `{view:"text"}`, un **visor de texto genérico** con «◂ ARCHIVO» siempre a mano;
  una **foto** de `~/photos` → `{view:"image"}`, un `GlitchImage` con glitch
  aleatorio; y una **ruta errónea / no visualizable** → `{view:"signal-lost"}`
  (el "404" del CRT, GlitchImage en modo roto). `link <id>` **imprime** el
  permalink `?display=…` a stdout (NO copia) y la copia real es `link <id> | xclip`
  (lo que despacha el botón "copiar permalink").
  **Easter egg de fotos** (`~/photos`): los PNG viven en `server/assets/photos/`
  (comprimidos <30 KB) y se transmiten **disfrazados** por `GET /api/fragments/:id`
  como un "datagrama" XML con los bytes **XOR-ofuscados + base64** (`server/src/http/fragments.ts`),
  para que inspeccionar la red en Chrome NO revele que son fotos (ni firma PNG, ni
  preview, ni content-type de imagen). El cliente (`api.fragmentData`) revierte el
  XOR y arma un `data:` URL en RAM. Es una ruta de **lectura** (no rompe el boundary;
  cero escritura). Los originales sin comprimir van a `/assets/` (gitignored).
  Flavor cyberpunk fiel-al-shell: `uname` (kernel **Arasaka**, `-a` completo) y
  `sudo`/`su` que **piden contraseña pero NUNCA hay una válida** — vía
  `ctx.requestAuth(...)` la consola entra en modo password (entrada enmascarada) y
  todo intento falla (`Sorry, try again.` / `Authentication failure`). `theme <color>`
  (cyan/teal/green/neon/red/ambar · `reset`) retematiza el acento en vivo (CSS vars
  en :root vía `fx.setAccent`; F5 restaura).
  **Robustez de paths**: `resolveNode(ctx, arg)` clasifica todo argumento (artículo
  / imagen / dir / texto-editable / inexistente) y cada comando decide o da un error
  unix claro (no falla a ciegas): `display` de un dir normal → aviso + signal-lost;
  `vi`/`nano`/`edit` editan CUALQUIER fichero de texto editable (artículos vía
  `patch`; estáticos como `/etc/motd`, `~/README` vía `staticOverlay` en RAM, F5
  restaura) y rechazan con mensaje fotos (binario), directorios, generados
  (sólo-lectura) e inexistentes. El editor es genérico: `EditTarget` = `{article,id}`
  | `{file,path}`.
- `osRuntime.ts` — `useOsRuntime`: carga corpus, `dispatch(cmd)`, viewIntent,
  consola, sync de URL/popstate, read/saveMarkdown.
- `MikoshiShell.tsx` — `ShellProvider`/`useShell`: HostEffects + Matrix + editor +
  orquestación de `soulkiller`.
- `Console.tsx` (consola TTY inline del footer), `BootScreen.tsx` (boot dentro del
  tubo), `MiniEditor.tsx` (`vi`/`nano`/`edit` táctil).

🔒 **Regla de oro fat-client:** todo corre en el navegador; sólo se **lee** vía
`api.ts`; `rm`/`vi`/`patch` mutan únicamente el overlay en RAM; **F5 lo restaura**.
Cero backend, cero persistencia, cero credenciales en el cliente. El esquema de URL
`?display=<ruta>` (equivale a teclear `display <ruta>`; con compat de entrada de los
viejos `?feed=<ruta>` y `?link=<uuid>`) mapea 1:1 con el fichero del VFS, resuelto
por ruta ESTRICTA. Cada acción de usuario (paginar,
filtrar tag, abrir ficha, volver, abrir original, copiar permalink→`link|xclip`,
buscar, teclado h/l/j/k/i/Esc/\`) se traduce a un comando despachado por el kernel,
no a `setState` suelto. Tests del motor: `bun test ./src/features/shell`. Trabajo en
la rama `feat/netfeed-shell`.
