# Imagen de la extensión `links` (contrato de ~/projects/mikoshi-stack).
# Multi-stage Bun: build (tsc + vite → dist/) y runtime mínimo. El backend
# Hono sirve el dist del SPA y la API en el MISMO puerto (:7100); el estado
# (SQLite WAL) vive en /data (DATA_DIR), montado como volumen por el quadlet
# generado por deploy.ts (~/data/mikoshi-stack/links → /data).
# ARM64 hoy (Jetson); la imagen base es multi-arch — AMD64 (Render) igual.

FROM docker.io/oven/bun:1 AS build
WORKDIR /app
COPY package.json bun.lock bunfig.toml ./
RUN bun install --frozen-lockfile
COPY . .
RUN bun run build

FROM docker.io/oven/bun:1-slim
WORKDIR /app
ENV NODE_ENV=production \
    PORT=7100 \
    DATA_DIR=/data
# Solo dependencias de producción en runtime.
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production
COPY server ./server
COPY --from=build /app/dist ./dist
VOLUME /data
EXPOSE 7100
# MIKOSHI_LINKS_ADMIN_KEY llega por env file del deploy
# (~/.config/mikoshi-stack/env.d/links.env) — NUNCA horneado en la imagen.
CMD ["bun", "server/index.ts"]
