// Utilidades de seguridad del backend: comparación timing-safe de la admin key y
// un rate-limit in-memory para /api/admin/*. Sin dependencias externas (Hono +
// node:crypto bastan). El rate-limit es por proceso: en producción hay UN solo
// proceso Bun (systemd --user), así que el estado en memoria es suficiente.
import { timingSafeEqual } from "node:crypto";
import type { Context, MiddlewareHandler } from "hono";

/**
 * Compara dos secretos en tiempo constante. Si difieren en longitud devuelve
 * false sin invocar timingSafeEqual (que exige buffers del mismo tamaño) — esa
 * fuga (saber la longitud) es irrelevante frente al valor del secreto.
 */
export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

/** IP del cliente: primer hop de X-Forwarded-For (lo pone el reverse proxy) con
 *  fallback a la dirección del socket de Bun. */
export function clientIp(c: Context): string {
  const xff = c.req.header("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first;
  }
  // Bun expone la conexión en c.env.server.requestIP(c.req.raw).
  const server = (c.env as { server?: { requestIP?: (r: Request) => { address?: string } | null } } | undefined)
    ?.server;
  const addr = server?.requestIP?.(c.req.raw)?.address;
  return addr ?? "unknown";
}

export interface RateLimitOptions {
  /** Ventana en ms. */
  windowMs: number;
  /** Máximo de peticiones por IP y ventana. */
  max: number;
}

/**
 * Rate-limit in-memory por IP (ventana fija). Pensado para montarse en
 * /api/admin/* ANTES del guard Bearer, de modo que también frene los intentos no
 * autenticados (fuerza bruta del token). Al exceder responde 429 + Retry-After.
 */
export function rateLimit(opts: RateLimitOptions): MiddlewareHandler {
  const hits = new Map<string, { count: number; resetAt: number }>();

  return async (c, next) => {
    const now = Date.now();
    const ip = clientIp(c);
    const entry = hits.get(ip);

    if (!entry || now >= entry.resetAt) {
      hits.set(ip, { count: 1, resetAt: now + opts.windowMs });
      // Limpieza oportunista de entradas caducadas para no crecer sin límite.
      if (hits.size > 1024) {
        for (const [k, v] of hits) if (now >= v.resetAt) hits.delete(k);
      }
      return next();
    }

    if (entry.count >= opts.max) {
      const retryAfter = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      return c.json({ error: "rate limited" }, 429, { "retry-after": String(retryAfter) });
    }

    entry.count += 1;
    return next();
  };
}
