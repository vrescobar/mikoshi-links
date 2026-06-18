#!/usr/bin/env bash
# Re-despliega mikoshi-links en el host remoto (idempotente, repetible).
#
# NO toca secretos: el `.env` (con la admin key) se crea UNA vez en el host
# durante el bootstrap (ver DEPLOYMENT.md, Parte A.0) y se conserva entre
# despliegues. Transporte autocontenido vía tar-over-ssh (sin rsync).
#
# El destino (user@host) se pasa como argumento o por la env MIKOSHI_LINKS_REMOTE
# (p.ej. en un `.env` local, gitignored). No hay default: hay que indicarlo.
#
# Uso:
#   scripts/deploy-remote.sh user@host.example
#   MIKOSHI_LINKS_REMOTE=user@host.example scripts/deploy-remote.sh
set -euo pipefail

# Carga MIKOSHI_LINKS_REMOTE (y otras vars de deploy) desde un .env local si existe.
if [[ -f .env ]]; then set -a; . ./.env; set +a; fi

REMOTE="${1:-${MIKOSHI_LINKS_REMOTE:?Falta el destino: pásalo como arg (user@host) o en MIKOSHI_LINKS_REMOTE}}"
APP_DIR="${MIKOSHI_LINKS_APP_DIR:-mikoshi-links}"

echo "▶ Desplegando a ${REMOTE}:~/${APP_DIR}"

# 1) Empaquetar fuentes (sin node_modules/.git/dist/data/.env) y extraer en el host.
tar czf - \
  --exclude='./node_modules' --exclude='./.git' --exclude='./dist' \
  --exclude='./data' --exclude='./.env' \
  . | ssh "$REMOTE" "mkdir -p ~/${APP_DIR} && tar xzf - -C ~/${APP_DIR}"

# 2) Instalar deps, compilar la SPA y reiniciar el servicio. Smoke al final.
ssh "$REMOTE" "
  set -e
  export PATH=\$HOME/.bun/bin:\$PATH
  export XDG_RUNTIME_DIR=/run/user/\$(id -u)
  cd ~/${APP_DIR}
  bun install
  bun run build
  systemctl --user restart mikoshi-links.service 2>/dev/null || \
    echo '⚠ servicio no instalado aún — ver DEPLOYMENT.md Parte A.0 (bootstrap)'
  sleep 1
  printf 'health: '; curl -s http://127.0.0.1:7100/api/health || true; echo
"
echo "✓ Despliegue completado en ${REMOTE}"
