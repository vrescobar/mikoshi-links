#!/usr/bin/env bash
# Arranca mikoshi-links en modo PRODUCCIÓN (API + SPA) sobre una BD temporal y
# corre la suite e2e de seguridad contra él. No toca producción ni la BD real.
#
#   bun run test:e2e:local        # build + levantar + auditar + limpiar
#
# Ejercita estáticos, fallback SPA y cabeceras de hardening en un entorno
# equivalente al deploy, sin necesidad del dominio público.
set -euo pipefail

cd "$(dirname "$0")/.."

PORT="${E2E_PORT:-7191}"
TMPDIR_DATA="$(mktemp -d)"
ADMIN_KEY="e2e-local-$(date +%s)"

cleanup() {
  [[ -n "${SERVER_PID:-}" ]] && kill "${SERVER_PID}" 2>/dev/null || true
  rm -rf "${TMPDIR_DATA}" 2>/dev/null || true
}
trap cleanup EXIT

echo "▸ build (tsc + vite)…"
bun run build >/dev/null

echo "▸ arrancando server en :${PORT} (BD temporal ${TMPDIR_DATA})…"
NODE_ENV=production \
PORT="${PORT}" \
HOST=127.0.0.1 \
SERVE_SPA=dist \
DATA_DIR="${TMPDIR_DATA}" \
MIKOSHI_LINKS_ADMIN_KEY="${ADMIN_KEY}" \
  bun server/index.ts >"${TMPDIR_DATA}/server.log" 2>&1 &
SERVER_PID=$!

echo "▸ esperando healthcheck…"
for i in $(seq 1 50); do
  if curl -fsS "http://127.0.0.1:${PORT}/api/health" >/dev/null 2>&1; then
    break
  fi
  if ! kill -0 "${SERVER_PID}" 2>/dev/null; then
    echo "✗ el server murió al arrancar:"; cat "${TMPDIR_DATA}/server.log"; exit 1
  fi
  sleep 0.2
done

echo "▸ corriendo suite e2e…"
MIKOSHI_LINKS_E2E_URL="http://127.0.0.1:${PORT}" \
MIKOSHI_LINKS_E2E_RATELIMIT=1 \
  bun test ./server/tests/e2e-security.test.ts
