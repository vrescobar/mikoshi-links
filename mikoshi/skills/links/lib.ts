/**
 * Skill `links` — lógica core, importable in-process por los tests (run.ts es
 * un shim fino stdin/stdout). Es el CLIENTE ADMIN reutilizable: habla con la
 * admin API de mikoshi-links (/api/admin/*) por Bearer.
 *
 * BOUNDARY: este fichero vive en el repo mikoshi-links y mikoshi lo IMPORTA vía
 * ext-install. Sólo hace fetch a la API de mikoshi-links (restricted-egress a
 * localhost:7100). No conoce, importa ni llama a nada de mikoshi.
 *
 * Seguridad: la admin key llega por env (MIKOSHI_LINKS_ADMIN_KEY), inyectada
 * por mikoshi desde su SecretStore — JAMÁS del input del tool (que escribe el
 * LLM).
 */

export interface CallerInfo {
  identityId?: string;
  jid?: string;
  displayName?: string;
}

export interface LinksEnvelope {
  tool: string;
  input: Record<string, unknown>;
  workspaceDir?: string;
  caller?: CallerInfo;
}

export interface LinksEnv {
  MIKOSHI_LINKS_ADMIN_KEY?: string;
  /** Base URL de la API de mikoshi-links, p.ej. "http://127.0.0.1:7100". */
  MIKOSHI_LINKS_API_URL?: string;
}

export type LinksResult =
  | { status: "succeeded"; output: unknown }
  | { status: "failed"; error: string };

function adminFetch(
  env: LinksEnv,
  path: string,
  init: RequestInit,
): Promise<Response> {
  const base = (env.MIKOSHI_LINKS_API_URL ?? "http://127.0.0.1:7100").replace(/\/$/, "");
  return fetch(`${base}${path}`, {
    ...init,
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${env.MIKOSHI_LINKS_ADMIN_KEY ?? ""}`,
      ...(init.headers ?? {}),
    },
  });
}

/**
 * Dispatcher de tools. STUB de scaffolding: el contrato de cada tool está
 * fijado (ver SKILL.md), pero la lógica de request/normalización se completa en
 * la fase de implementación (ver ~/projects/mikoshi-links/TASKS.md, épica E).
 */
export async function runLinks(envelope: LinksEnvelope, env: LinksEnv): Promise<LinksResult> {
  if (!env.MIKOSHI_LINKS_ADMIN_KEY) {
    return { status: "failed", error: "MIKOSHI_LINKS_ADMIN_KEY no configurada" };
  }

  switch (envelope.tool) {
    // Lee categorías existentes para que mikoshi reutilice tags previos.
    case "list_tags": {
      // TODO(impl): GET /api/admin/tags y devolver [{label,color,glyph}].
      void adminFetch;
      return { status: "failed", error: "list_tags: TODO (scaffolding)" };
    }
    // Lista noticias recientes (contexto antes de postear, evita duplicados).
    case "list_recent_links": {
      // TODO(impl): GET /api/links (o admin equivalente).
      return { status: "failed", error: "list_recent_links: TODO (scaffolding)" };
    }
    // Publica una noticia nueva.
    case "post_link": {
      // TODO(impl): POST /api/admin/links con { title, url, day?, tags? }.
      return { status: "failed", error: "post_link: TODO (scaffolding)" };
    }
    default:
      return { status: "failed", error: `tool desconocido: ${envelope.tool}` };
  }
}
