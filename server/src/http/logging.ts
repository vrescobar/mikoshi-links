// Log de peticiones de ESCRITURA (admin). No existía log por petición, así que un
// 4xx/413/429 sobre las escrituras de mikoshi era invisible. Este middleware emite
// una línea JSON por cada petición a /api/admin/* con su status FINAL (incluidos
// 401 del guard Bearer, 413 del cap de cuerpo y 429 del rate-limit) para que
// `journalctl` tenga la prueba.
//
// Sólo METADATOS: nunca el header Authorization ni el cuerpo. Volumen ínfimo
// (escrituras de un único cliente), así que va siempre activo, sin gate de env.
import type { MiddlewareHandler } from "hono";
import { clientIp } from "./security";

/** Middleware que registra método, ruta, status, IP (consciente de TRUST_PROXY) y
 *  duración de cada petición admin. Debe montarse el PRIMERO bajo /api/admin/*
 *  para envolver el resto y ver el status definitivo. */
export function adminAccessLog(): MiddlewareHandler {
  return async (c, next) => {
    const start = Date.now();
    await next();
    const ms = Date.now() - start;
    const path = new URL(c.req.url).pathname;
    console.log(
      JSON.stringify({
        t: new Date().toISOString(),
        evt: "admin",
        method: c.req.method,
        path,
        status: c.res.status,
        ip: clientIp(c),
        ms,
      }),
    );
  };
}
