# DEPLOYMENT — Mikoshi Links

Runbook **repetible** para desplegar y operar mikoshi-links en producción tras un
reverse proxy. Despliegue de referencia: `https://links.example.com`
(host prestado por `luis`). Pensado para que cualquier agente/persona pueda
re-desplegar o modificar el setup en el futuro.

> **Secretos**: la admin key **nunca** se commitea. Vive sólo en `~/mikoshi-links/.env`
> del host (chmod 600) y, en el lado mikoshi, en el SecretStore cifrado
> (`data/secrets.db`). Este documento no contiene valores de secretos.

## Arquitectura

```
Internet ──TLS─▶ Nginx Proxy Manager (:443, root) ──http─▶ bun (proceso de victor)
  links.example.com        proxy-host          127.0.0.1|bridge:7100
                                                              │ sirve dist/ + /api/*
mikoshi (Jetson) ──HTTPS Bearer─▶ /api/admin/*               SQLite ~/mikoshi-links/data/links.sqlite
```

- **Autónomo**: el proceso remoto no hace llamadas salientes, no tiene usuarios, sólo escucha.
- **Un solo proceso Bun** (`bun server/index.ts`) sirve la **SPA compilada** (`dist/`) y la
  **API** en el mismo puerto. Estado en SQLite propio.
- **Lectura** (`GET /api/*`) pública; **escritura** (`/api/admin/*`) sólo con Bearer (timing-safe,
  rate-limited) + TLS. La app emite cabeceras de hardening (CSP/HSTS/`X-Frame-Options`/`nosniff`).
  Defensa en profundidad opcional: allowlist de IP del Jetson para `/api/admin/*` en el proxy
  (ver [`deploy/HANDOFF-luis.md`](deploy/HANDOFF-luis.md), paso 4).
- Sin contenedores en el lado de la app (la cuenta del host no tiene acceso a Docker). Lo
  mantiene vivo `systemd --user`. El TLS lo termina el proxy (NPM), no la app.

## Variables del despliegue de referencia

| Qué | Valor |
|---|---|
| Host (SSH) | `victor@REDACTED` (IP pública, ya en DNS) |
| Subdominio | `links.example.com` |
| Puerto interno | `7100` (loopback/bridge, **no** expuesto en la IP pública) |
| Dir de la app | `~/mikoshi-links` (en el host) |
| Servicio | `systemd --user`: `mikoshi-links.service` |
| Proxy | Nginx Proxy Manager (contenedor, panel `:81`) |

---

## Parte A — Despliegue de la app (lo hace `victor`, sin root)

### A.0 · Primera vez: bootstrap
```bash
REMOTE=victor@REDACTED

# 1) Bun en el host (userspace)
ssh "$REMOTE" 'command -v ~/.bun/bin/bun || curl -fsSL https://bun.sh/install | bash'

# 2) Subir el código (autocontenido, sin rsync — tar-over-ssh). Desde el repo:
tar czf - --exclude=./node_modules --exclude=./.git --exclude=./dist --exclude=./data --exclude=./.env . \
  | ssh "$REMOTE" 'mkdir -p ~/mikoshi-links && tar xzf - -C ~/mikoshi-links'

# 3) Instalar deps + compilar la SPA en el host (amd64; bun:sqlite va integrado)
ssh "$REMOTE" 'export PATH=$HOME/.bun/bin:$PATH; cd ~/mikoshi-links && bun install && bun run build'

# 4) .env con la admin key (generada en el host; chmod 600). HOST inicial=127.0.0.1
#    (no expone :7100). Se ajusta tras saber la red de NPM (ver Parte B).
ssh "$REMOTE" 'cd ~/mikoshi-links && mkdir -p data && [ -f .env ] || { umask 077; cat > .env <<EOF
NODE_ENV=production
PORT=7100
HOST=127.0.0.1
DATA_DIR=/home/victor/mikoshi-links/data
MIKOSHI_LINKS_ADMIN_KEY=$(openssl rand -hex 32)
EOF
chmod 600 .env; echo ".env creado"; }'

# 5) Servicio systemd --user
ssh "$REMOTE" 'export XDG_RUNTIME_DIR=/run/user/$(id -u); mkdir -p ~/.config/systemd/user; cat > ~/.config/systemd/user/mikoshi-links.service <<UNIT
[Unit]
Description=mikoshi-links (NetFeed) — feed diario estilo HN
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=/home/victor/mikoshi-links
EnvironmentFile=/home/victor/mikoshi-links/.env
ExecStart=/home/victor/.bun/bin/bun server/index.ts
Restart=on-failure
RestartSec=2

[Install]
WantedBy=default.target
UNIT
systemctl --user daemon-reload && systemctl --user enable --now mikoshi-links.service'

# 6) Smoke
ssh "$REMOTE" 'curl -s http://127.0.0.1:7100/api/health'   # → {"ok":true}
```

### A.1 · Re-despliegue / actualización (repetible)
Tras cambios en el repo, un solo comando (conserva `.env` y la BD):
```bash
scripts/deploy-remote.sh victor@REDACTED
```
El script: empaqueta → `bun install` → `bun run build` → `systemctl --user restart` → smoke.

### A.2 · Ajustar el bind (`HOST`) según la red de NPM
Por defecto `HOST=127.0.0.1` (cero exposición). Cuando `luis` confirme cómo alcanza NPM al host
(ver `deploy/HANDOFF-luis.md`):
```bash
ssh "$REMOTE" 'cd ~/mikoshi-links && sed -i "s/^HOST=.*/HOST=172.17.0.1/" .env && \
  export XDG_RUNTIME_DIR=/run/user/$(id -u); systemctl --user restart mikoshi-links'
```
(usar el gateway correcto: `127.0.0.1` si NPM usa `network_mode: host`, `172.17.0.1` bridge por
defecto, o el gateway de la red de compose de NPM).

---

## Parte B — Pasos con privilegios (los hace `luis`/root)

Checklist copy-paste en **[`deploy/HANDOFF-luis.md`](deploy/HANDOFF-luis.md)**:
1. **DNS** `A links.example.com → REDACTED`.
2. **NPM Proxy Host** → `http` a `<host-que-ve-NPM>:7100`, con **Let's Encrypt + Force SSL + HTTP/2**.
3. **`sudo loginctl enable-linger victor`** (para que el servicio sobreviva a logout / boot).

---

## Parte C — Wiring de mikoshi (en la Jetson, repo `~/projects/mikoshi`)

Para que **mikoshi escriba** en este despliegue, el skill `links` debe apuntar a la URL de prod
vía secreto, y la extensión debe estar instalada.

1. **Catálogo de secretos** — `config/secrets.yaml` (ya añadido):
   ```yaml
   - name: mikoshi_links_admin_key
     scope: system
   - name: mikoshi_links_api_url
     scope: system
   ```
2. **Provisionar valores** en el SecretStore (`data/secrets.db`, scope system/global).
   Modo **interactivo** (recomendado; pega el valor cuando lo pida):
   ```bash
   cd ~/projects/mikoshi
   bun src/cli.ts secrets set mikoshi_links_api_url     # → https://links.example.com
   bun src/cli.ts secrets set mikoshi_links_admin_key   # → la key del .env del host
   bun src/cli.ts secrets list | grep links             # verificar (nunca muestra valores)
   ```
   > ⚠ El flag `--from-stdin` del CLI **no lee bien el pipe bajo Bun** (readline pierde stdin por
   > timing). Para scripting, leer el valor con `Bun.stdin.text()` contra `SecretStoreImpl`
   > directamente (ver cómo se provisionó este despliegue). La key del host se obtiene sin
   > exponerla: `ssh victor@<host> 'grep ^MIKOSHI_LINKS_ADMIN_KEY ~/mikoshi-links/.env | cut -d= -f2'`.

   El runner del skill inyecta `mikoshi_links_admin_key`→`MIKOSHI_LINKS_ADMIN_KEY` y
   `mikoshi_links_api_url`→`MIKOSHI_LINKS_API_URL` (MAYÚSCULAS). `lib.ts` ya usa esa URL.
3. **Registrar la extensión en el stack** (hecho). En `mikoshi-stack/stack.yaml`, `links` entra
   como **`managed: external`** (sin contenedor local; el servicio vive remoto). Con el tag
   `v0.1.0` creado:
   ```bash
   cd ~/projects/mikoshi-stack
   bun scripts/deploy.ts --only links --dry-run   # revisar
   bun scripts/deploy.ts --only links             # ext-install: registra + copia skills/links
   ```
   `ext-install` es idempotente y **no rota** la admin key si ya existe (reutiliza
   `mikoshi_links_admin_key`). El manifiesto (`mikoshi-extension.yaml`) declara
   `upstream: https://links.example.com` (registro + healthcheck).
4. **Reiniciar mikoshi** para cargar el skill (el `SkillRegistry` carga en el arranque):
   ```bash
   systemctl --user restart whatsapp-soul-agent-runtime
   curl -s http://127.0.0.1:7777/api/v1/skills | grep -o links   # debe aparecer
   ```

> **Rotar la admin key**: regenerar en el host (`openssl rand -hex 32` → `.env` → restart del
> servicio) y re-provisionar `mikoshi_links_admin_key` en el SecretStore (paso C.2). Ambos lados
> deben coincidir.

---

## Verificación end-to-end (cuando A+B+C estén)

```bash
curl -sI  https://links.example.com/            # 200, cert válido, server: openresty
curl -s   https://links.example.com/api/health  # {"ok":true}
curl -s -o/dev/null -w '%{http_code}\n' https://links.example.com/api/admin/tags  # 401 sin Bearer
# desde mikoshi: invocar el skill post_link → 201 → recargar la web y ver la noticia
```

### Auditoría de exposición/seguridad
Suite e2e read-only que verifica que el deploy no expone de más (admin protegido, whitelist de
campos públicos sin `url_canon`, RSS limpio, sin fugas en cabeceras/cuerpos, sin servir
`.env`/`.git`/`*.sqlite`, y cabeceras de hardening). **No usa la admin key** (sólo caminos de
rechazo):

```bash
# Contra el deploy real (read-only):
MIKOSHI_LINKS_E2E_URL=https://links.example.com bun run test:e2e
# Contra un server local en modo producción (BD temporal, no toca prod):
bun run test:e2e:local
```

El lado mikoshi tiene además un test de contrato (`mikoshi/skills/links/lib.test.ts`) que asegura
que el `POST` sólo lleva `{title,url,day,summary,tags}` — ni thumbnails, ni `og_json`, ni secretos.

## Operación (en el host)
```bash
systemctl --user status   mikoshi-links     # estado
systemctl --user restart  mikoshi-links     # reiniciar (tras editar .env)
journalctl --user -u mikoshi-links -n 50    # logs
```

## Estado actual del despliegue de referencia
- **Parte A** (app remota): ✅ servicio activo en `127.0.0.1:7100`, SPA+API, BD vacía y limpia;
  ciclo POST→GET→DELETE verificado; `:7100` no accesible desde la IP pública.
- **Parte B** (root, `luis`): 🟡 **DNS ya resuelve** (`netfeed → REDACTED`); **NPM
  proxy-host + cert Let's Encrypt + linger PENDIENTES** (HTTPS aún da 000). Handoff entregado.
- **Parte C** (mikoshi): ✅ extensión registrada (`managed: external`, `upstream` remoto), skill
  `links` instalado y cargado (en `/api/v1/skills`), secretos provisionados y **verificados**
  (`mikoshi_links_admin_key` coincide con el `.env` del host por sha256;
  `mikoshi_links_api_url=https://links.example.com`).
- **End-to-end**: funcionará en cuanto `luis` levante el proxy-host + cert (DNS ya está). El
  skill ya apunta al sitio correcto con la key correcta; no requiere más cambios por nuestra parte.
