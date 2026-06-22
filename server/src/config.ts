// Config derivada del entorno. Se lee `process.env` en cada llamada (sin
// memoizar) a propósito: barato, y deja que los tests fijen/restauren la variable
// sin reiniciar el módulo.
import { domainFromUrl } from "./domain/derive";

/**
 * Dominio público propio (el de `PUBLIC_BASE_URL`), p.ej.
 * "netfeed.salmorejoperfecto.com". Cadena vacía si `PUBLIC_BASE_URL` no está
 * definida o no es una URL válida.
 *
 * Se usa para que el feed NO se liste a sí mismo: el heartbeat que mikoshi
 * autopublica cada día (un enlace al dominio propio) es no-contenido y se oculta
 * en todas las vistas de lectura. Vacío ⇒ sin filtro (dev/local intactos).
 */
export function selfDomain(): string {
  return domainFromUrl(process.env.PUBLIC_BASE_URL ?? "");
}
