#!/usr/bin/env bash
# Re-despliega mikoshi-links en el host remoto (idempotente, repetible).
#
# NO toca secretos: el `.env` (con la admin key) se crea UNA vez en el host
# durante el bootstrap (ver DEPLOYMENT.md, Parte A.0) y se conserva entre
# despliegues. Transporte autocontenido vía tar-over-ssh (sin rsync).
#
# Uso:
#   scripts/deploy-remote.sh [user@host]
#   MIKOSHI_LINKS_REMOTE=victor@1.2.3.4 scripts/deploy-remote.sh
set -euo pipefail

REMOTE="${1:-${MIKOSHI_LINKS_REMOTE:-victor@REDACTED}}"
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
