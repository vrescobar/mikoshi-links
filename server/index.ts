// Bootstrap del servidor. La BD (db.ts) aplica migraciones al importarse; aquí
// construimos la app Hono y la servimos con Bun.serve.
//
// Mismo puerto para API + SPA (en prod). En dev, sólo la API: la SPA la sirve
// Vite (bun run dev) con proxy /api → aquí.
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { db } from "./db";
import { createApp } from "./src/http/app";

const PORT = Number(process.env.PORT ?? 7100);
// Interfaz de escucha. Por defecto 0.0.0.0 (compat dev). En despliegues tras un
// reverse proxy conviene fijar HOST a la dirección que SÓLO ve el proxy (p.ej.
// el gateway del bridge de Docker) para no exponer el puerto en claro en la IP
// pública — el TLS lo termina el proxy.
const HOST = process.env.HOST ?? "0.0.0.0";
const isProd = process.env.NODE_ENV === "production";

// Fail-fast en producción: sin admin key, mikoshi no podría escribir y la
// extensión no cumpliría su propósito. En dev/test se permite (la admin API
// queda en 503 hasta que se configure).
const adminKey = process.env.MIKOSHI_LINKS_ADMIN_KEY;
if (isProd && !adminKey) {
  console.error("FATAL: define MIKOSHI_LINKS_ADMIN_KEY en producción.");
  process.exit(1);
}

// SERVE_SPA: directorio del SPA compilado (por defecto `dist`, si existe).
// SERVE_SPA=off lo desactiva (dev usa el proxy de Vite).
function resolveSpaDir(): string | undefined {
  const raw = process.env.SERVE_SPA;
  if (/^(off|0|false)$/i.test(raw ?? "")) return undefined;
  const dir = resolve(raw && raw.length > 0 ? raw : "dist");
  return existsSync(dir) ? dir : undefined;
}

const app = createApp({
  db,
  ...(adminKey ? { adminKey } : {}),
  ...((): { spaDir?: string } => {
    const spaDir = resolveSpaDir();
    return spaDir ? { spaDir } : {};
  })(),
});

const server = Bun.serve({ port: PORT, hostname: HOST, fetch: app.fetch });
console.log(`mikoshi-links escuchando en http://${HOST}:${server.port}`);
