# DEPLOYMENT — Mikoshi Links

Runbook **repetible** para desplegar y operar mikoshi-links en producción tras un
reverse proxy. Pensado para que cualquier agente/persona pueda re-desplegar o
modificar el setup en el futuro.

> **Secretos**: la admin key **nunca** se commitea. Vive sólo en `~/mikoshi-links/.env`
> del host (chmod 600) y, en el lado mikoshi, en el SecretStore cifrado
> (`data/secrets.db`). Este documento no contiene valores de secretos. El destino
> del despliegue (`user@host`) y la URL pública viven en un `.env` local
> (gitignored); ver `.env.example`.

## Arquitectura

```
Internet ──TLS─▶ Reverse proxy (:443, root) ──http─▶ bun (proceso de usuario)
  links.example.com         proxy-host          127.0.0.1|bridge:7100
                                                    │ sirve dist/ + /api/*
mikoshi ──HTTPS Bearer─▶ /api/admin/*              SQLite ~/mikoshi-links/data/links.sqlite
```

- **Autónomo**: el proceso remoto no hace llamadas salientes, no tiene usuarios, sólo escucha.
- **Un solo proceso Bun** (`bun server/index.ts`) sirve la **SPA compilada** (`dist/`) y la
  **API** en el mismo puerto. Estado en SQLite propio.
- **Lectura** (`GET /api/*`) pública; **escritura** (`/api/admin/*`) sólo con Bearer (timing-safe,
  rate-limited) + TLS. La app emite cabeceras de hardening (CSP/HSTS/`X-Frame-Options`/`nosniff`).
  Defensa en profundidad opcional: allowlist de IP del cliente de escritura para `/api/admin/*`
  en el proxy.
- Sin contenedores en el lado de la app (si la cuenta del host no tiene acceso a Docker). Lo
  mantiene vivo `systemd --user`. El TLS lo termina el proxy, no la app.

## Convenciones de este runbook

- `$REMOTE` = `user@host` del servidor (defínelo en tu `.env` como `MIKOSHI_LINKS_REMOTE`
  o expórtalo en la shell). No hay valores reales en este repo.
- `links.example.com` = tu subdominio público (sustitúyelo por el tuyo).
- Puerto interno: **7100** (loopback/bridge, **no** expuesto en la IP pública).
- Dir de la app en el host: `~/mikoshi-links`. Servicio: `systemd --user` (`mikoshi-links.service`).

---

## Parte A — Despliegue de la app (sin root)

### A.0 · Primera vez: bootstrap
```bash
REMOTE=user@host          # o: source .env

# 1) Bun en el host (userspace)
ssh "$REMOTE" 'command -v ~/.bun/bin/bun || curl -fsSL https://bun.sh/install | bash'

# 2) Subir el código (autocontenido, sin rsync — tar-over-ssh). Desde el repo:
tar czf - --exclude=./node_modules --exclude=./.git --exclude=./dist --exclude=./data --exclude=./.env . \
  | ssh "$REMOTE" 'mkdir -p ~/mikoshi-links && tar xzf - -C ~/mikoshi-links'

# 3) Instalar deps + compilar la SPA en el host (bun:sqlite va integrado)
ssh "$REMOTE" 'export PATH=$HOME/.bun/bin:$PATH; cd ~/mikoshi-links && bun install && bun run build'

# 4) .env con la admin key (generada en el host; chmod 600). HOST inicial=127.0.0.1
#    (no expone :7100). Se ajusta tras saber la red del proxy (ver Parte B).
ssh "$REMOTE" 'cd ~/mikoshi-links && mkdir -p data && [ -f .env ] || { umask 077; cat > .env <<EOF
NODE_ENV=production
PORT=7100
HOST=127.0.0.1
DATA_DIR=$HOME/mikoshi-links/data
MIKOSHI_LINKS_ADMIN_KEY=$(openssl rand -hex 32)
PUBLIC_BASE_URL=https://links.example.com
EOF
chmod 600 .env; echo ".env creado"; }'
#    `PUBLIC_BASE_URL` (pon TU dominio real): doble papel — fallback del origin del
#    RSS y, por su dominio, marca el heartbeat "al dominio propio" que mikoshi
#    autopublica para OCULTARLO del feed/RSS/stats. Vacío ⇒ no se filtra.

# 5) Servicio systemd --user
ssh "$REMOTE" 'export XDG_RUNTIME_DIR=/run/user/$(id -u); mkdir -p ~/.config/systemd/user; cat > ~/.config/systemd/user/mikoshi-links.service <<UNIT
[Unit]
Description=mikoshi-links (NetFeed) — feed diario estilo HN
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=%h/mikoshi-links
EnvironmentFile=%h/mikoshi-links/.env
ExecStart=%h/.bun/bin/bun server/index.ts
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
scripts/deploy-remote.sh "$REMOTE"     # o sin arg si MIKOSHI_LINKS_REMOTE está en .env
```
El script: empaqueta → `bun install` → `bun run build` → `systemctl --user restart` → smoke.

### A.2 · Ajustar el bind (`HOST`) según la red del proxy
Por defecto `HOST=127.0.0.1` (cero exposición). Cuando sepas cómo alcanza el proxy al host:
```bash
ssh "$REMOTE" 'cd ~/mikoshi-links && sed -i "s/^HOST=.*/HOST=172.17.0.1/" .env && \
  export XDG_RUNTIME_DIR=/run/user/$(id -u); systemctl --user restart mikoshi-links'
```
(usar el gateway correcto: `127.0.0.1` si el proxy usa `network_mode: host`, `172.17.0.1`
bridge por defecto, o el gateway de la red de compose del proxy).

---

## Parte B — Pasos con privilegios (root)

1. **DNS** — registro `A links.example.com → <IP pública del host>` (o `CNAME` al apex).
2. **Proxy host** → `http` a `<host-que-ve-el-proxy>:7100`, con **TLS (Let's Encrypt) +
   Force SSL + HTTP/2**. El `HOST` de la app (Parte A.2) debe coincidir con cómo lo alcanza
   el proxy. Como la app queda detrás de **un** proxy que normaliza `X-Forwarded-For`,
   pon **`TRUST_PROXY=1`** en el `.env` del host para que el rate-limit de `/api/admin/*`
   use la IP real del cliente (sin proxy de confianza, el XFF se ignora — es lo seguro por
   defecto, pero todas las peticiones compartirían cubeta).
3. **`sudo loginctl enable-linger <usuario>`** — para que el servicio sobreviva a logout / boot.
4. *(Opcional, recomendado)* En el proxy, restringir `/api/admin/*` a la IP de egress del
   cliente de escritura (mikoshi) y `deny all` al resto. El Bearer sigue siendo la defensa
   primaria; esto es una capa extra. No afecta a la lectura pública.

---

## Parte C — Wiring de mikoshi (en la Jetson, repo `~/projects/mikoshi`)

Para que **mikoshi escriba** en este despliegue, el skill `links` debe apuntar a la URL de prod
vía secreto, y la extensión debe estar instalada.

1. **Catálogo de secretos** — `config/secrets.yaml`:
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
   > directamente. La key del host se obtiene sin exponerla:
   > `ssh "$REMOTE" 'grep ^MIKOSHI_LINKS_ADMIN_KEY ~/mikoshi-links/.env | cut -d= -f2'`.

   El runner del skill inyecta `mikoshi_links_admin_key`→`MIKOSHI_LINKS_ADMIN_KEY` y
   `mikoshi_links_api_url`→`MIKOSHI_LINKS_API_URL` (MAYÚSCULAS). `lib.ts` ya usa esa URL.
3. **Registrar la extensión en el stack**. En `mikoshi-stack/stack.yaml`, `links` entra
   como **`managed: external`** (sin contenedor local; el servicio vive remoto):
   ```bash
   cd ~/projects/mikoshi-stack
   bun scripts/deploy.ts --only links --dry-run   # revisar
   bun scripts/deploy.ts --only links             # ext-install: registra + copia skills/links
   ```
   `ext-install` es idempotente y **no rota** la admin key si ya existe (reutiliza
   `mikoshi_links_admin_key`). El manifiesto (`mikoshi-extension.yaml`) declara
   `upstream` (registro + healthcheck).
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
curl -sI  https://links.example.com/            # 200, cert válido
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

**Dependencias (supply-chain).** Antes de cada deploy, `bun run audit` (`bun audit`) revisa las
deps contra avisos conocidos. Conviene cablearlo en CI cuando lo haya; hoy es un paso manual del
runbook.

## Operación (en el host)
```bash
systemctl --user status   mikoshi-links     # estado
systemctl --user restart  mikoshi-links     # reiniciar (tras editar .env)
journalctl --user -u mikoshi-links -n 50    # logs
```

**Log de peticiones admin.** Cada petición a `/api/admin/*` emite una línea JSON
(`{evt:"admin",method,path,status,ip,ms}`) con su **status final** (incl. 401/413/429).
Sólo metadatos: nunca el Bearer ni el cuerpo. Para auditar la escritura de mikoshi (p.ej.
un día con menos enlaces de lo esperado, para descartar rechazos):
```bash
journalctl --user -u mikoshi-links --since today | grep '"evt":"admin"'
journalctl --user -u mikoshi-links --since today | grep '"evt":"admin"' | grep -v '"status":20'  # sólo no-2xx
```
