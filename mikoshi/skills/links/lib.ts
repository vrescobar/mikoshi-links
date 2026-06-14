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

async function adminFetch(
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

// ── Formas normalizadas que devolvemos al LLM (concisas, sin ids ruidosos) ──

interface TagShape {
  label: string;
  color: string;
  glyph: string | null;
}
interface LinkShape {
  title: string;
  url: string;
  domain: string;
  day: string;
  summary: string | null;
  tags: string[];
}
interface ApiTag {
  label: string;
  color: string;
  glyph: string | null;
}
interface ApiLink {
  title: string;
  url: string;
  domain: string;
  day: string;
  summary: string | null;
  tags: ApiTag[];
}

function normTag(t: ApiTag): TagShape {
  return { label: t.label, color: t.color, glyph: t.glyph ?? null };
}
function normLink(l: ApiLink): LinkShape {
  return {
    title: l.title,
    url: l.url,
    domain: l.domain,
    day: l.day,
    summary: l.summary ?? null,
    tags: (l.tags ?? []).map((t) => t.label),
  };
}

/** Lee el cuerpo de error de la API y lo resume para el LLM. */
async function describeError(res: Response): Promise<string> {
  let detail = "";
  try {
    const body = (await res.json()) as { error?: string; issues?: unknown };
    detail = body.error ?? "";
    if (body.issues) detail += ` ${JSON.stringify(body.issues)}`;
  } catch {
    // sin cuerpo JSON; el status basta.
  }
  return `HTTP ${res.status}${detail ? `: ${detail}` : ""}`;
}

// ── Entrada de post_link (la escribe el LLM; saneamos lo mínimo) ──

interface TagArg {
  label: string;
  color?: string;
  glyph?: string | null;
}

function parseTags(raw: unknown): TagArg[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!Array.isArray(raw)) throw new Error("`tags` debe ser una lista");
  return raw.map((item) => {
    if (typeof item !== "object" || item === null) throw new Error("cada tag debe ser un objeto");
    const t = item as Record<string, unknown>;
    if (typeof t.label !== "string" || t.label.trim() === "") {
      throw new Error("cada tag necesita `label`");
    }
    const out: TagArg = { label: t.label.trim() };
    if (typeof t.color === "string") out.color = t.color;
    if (typeof t.glyph === "string") out.glyph = t.glyph;
    return out;
  });
}

function asString(v: unknown, field: string, required: boolean): string | undefined {
  if (v === undefined || v === null) {
    if (required) throw new Error(`falta el campo obligatorio \`${field}\``);
    return undefined;
  }
  if (typeof v !== "string" || v.trim() === "") throw new Error(`\`${field}\` debe ser texto no vacío`);
  return v.trim();
}

/**
 * Dispatcher de tools del skill. Es el cliente admin: habla SÓLO con la API de
 * mikoshi-links (/api/* y /api/admin/*) por Bearer. Sin conocimiento de mikoshi.
 */
export async function runLinks(envelope: LinksEnvelope, env: LinksEnv): Promise<LinksResult> {
  if (!env.MIKOSHI_LINKS_ADMIN_KEY) {
    return { status: "failed", error: "MIKOSHI_LINKS_ADMIN_KEY no configurada" };
  }
  const input = envelope.input ?? {};

  try {
    switch (envelope.tool) {
      // Lee categorías existentes para que mikoshi reutilice tags previos.
      case "list_tags": {
        const res = await adminFetch(env, "/api/admin/tags", { method: "GET" });
        if (!res.ok) return { status: "failed", error: await describeError(res) };
        const body = (await res.json()) as { tags: ApiTag[] };
        return { status: "succeeded", output: { tags: body.tags.map(normTag) } };
      }

      // Lista noticias recientes (contexto antes de postear, evita duplicados).
      case "list_recent_links": {
        const day = asString(input.day, "day", false);
        const path = day ? `/api/links?day=${encodeURIComponent(day)}` : "/api/links";
        const res = await adminFetch(env, path, { method: "GET" });
        if (!res.ok) return { status: "failed", error: await describeError(res) };
        const body = (await res.json()) as { day: string | null; links: ApiLink[] };
        return {
          status: "succeeded",
          output: { day: body.day, links: body.links.map(normLink) },
        };
      }

      // Publica una noticia nueva.
      case "post_link": {
        const payload: Record<string, unknown> = {
          title: asString(input.title, "title", true),
          url: asString(input.url, "url", true),
        };
        const day = asString(input.day, "day", false);
        if (day) payload.day = day;
        const summary = asString(input.summary, "summary", false);
        if (summary) payload.summary = summary;
        const tags = parseTags(input.tags);
        if (tags) payload.tags = tags;

        const res = await adminFetch(env, "/api/admin/links", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        if (!res.ok) return { status: "failed", error: await describeError(res) };
        const body = (await res.json()) as { link: ApiLink };
        return { status: "succeeded", output: { link: normLink(body.link) } };
      }

      default:
        return { status: "failed", error: `tool desconocido: ${envelope.tool}` };
    }
  } catch (err) {
    return { status: "failed", error: err instanceof Error ? err.message : String(err) };
  }
}
