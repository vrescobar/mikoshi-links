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
  // F5 (defensa en profundidad): la base URL llega del SecretStore de mikoshi y la
  // ruta es un literal de este fichero — nunca la fija el LLM. Aun así exigimos
  // http(s) para que un valor manipulado no convierta el cliente en un vector
  // (file:, data:…). Junto a redirect:"manual" acota el egress a la API declarada.
  if (!/^https?:\/\//i.test(base)) {
    throw new Error("MIKOSHI_LINKS_API_URL debe ser una URL http(s)");
  }
  return fetch(`${base}${path}`, {
    ...init,
    // F5: NO seguir redirecciones. La API admin nunca redirige; si el host está
    // comprometido, un 3xx hacia un loopback del Jetson sería SSRF (ciego) desde
    // el subproceso. Con "manual" un 3xx llega como respuesta no-ok → describeError.
    redirect: "manual",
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

// ── Defensa contra prompt-injection desde un host de links COMPROMETIDO ──
// El host devuelve estos cuerpos al skill, que mikoshi inyecta en el contexto de
// su LLM. Aunque el host esté comprometido, NO debe poder inyectar instrucciones
// arbitrarias ni inflar el contexto. Por eso: tratamos toda respuesta como DATO
// no fiable — coercionamos a string, quitamos caracteres de control (saltos de
// línea con los que se fingen "mensajes de sistema"), colapsamos espacios y
// recortamos a un máximo por campo. (La barrera de "untrusted envelope" en el
// runtime de mikoshi es complementaria y vive en SU repo — ver SKILL.md.)
const CAP = {
  title: 300,
  url: 2000,
  domain: 256,
  day: 16,
  summary: 2000,
  label: 64,
  color: 16,
  glyph: 8,
} as const;
/** Cap máximo de elementos que devolvemos al LLM (anti context-flood). */
const MAX_ITEMS = 100;
const MAX_TAGS = 500;
const MAX_DETAIL = 200;

/** Coerciona a string, quita control chars, colapsa espacios y recorta a `max`. */
function clean(v: unknown, max: number): string {
  const s = typeof v === "string" ? v : v === null || v === undefined ? "" : String(v);
  let out = "";
  for (const ch of s) {
    const code = ch.codePointAt(0) ?? 0;
    out += code < 0x20 || code === 0x7f ? " " : ch; // control/DEL → espacio
  }
  out = out.replace(/\s+/g, " ").trim();
  return out.length > max ? out.slice(0, max) : out;
}

function normTag(t: ApiTag): TagShape {
  const glyph = t && t.glyph != null ? clean(t.glyph, CAP.glyph) : null;
  return { label: clean(t?.label, CAP.label), color: clean(t?.color, CAP.color), glyph: glyph || null };
}
function normLink(l: ApiLink): LinkShape {
  const rawTags = Array.isArray(l?.tags) ? l.tags : [];
  return {
    title: clean(l?.title, CAP.title),
    url: clean(l?.url, CAP.url),
    domain: clean(l?.domain, CAP.domain),
    day: clean(l?.day, CAP.day),
    summary: l && l.summary != null ? clean(l.summary, CAP.summary) : null,
    tags: rawTags.slice(0, MAX_TAGS).map((t) => clean(t && typeof t === "object" ? t.label : t, CAP.label)).filter(Boolean),
  };
}

/** Lee el cuerpo de error de la API y lo resume para el LLM. El cuerpo lo controla
 *  el host (posible canal de inyección), así que sólo devolvemos el status y un
 *  detalle saneado y acotado — sin `issues` crudos (vector de inflado/inyección). */
async function describeError(res: Response): Promise<string> {
  let detail = "";
  try {
    const body = (await res.json()) as { error?: unknown };
    detail = clean(body?.error, MAX_DETAIL);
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
        const body = (await res.json()) as { tags?: ApiTag[] };
        const tags = Array.isArray(body.tags) ? body.tags.slice(0, MAX_TAGS).map(normTag) : [];
        return { status: "succeeded", output: { tags } };
      }

      // Lista noticias recientes (contexto antes de postear, evita duplicados).
      case "list_recent_links": {
        const day = asString(input.day, "day", false);
        const path = day ? `/api/links?day=${encodeURIComponent(day)}` : "/api/links";
        const res = await adminFetch(env, path, { method: "GET" });
        if (!res.ok) return { status: "failed", error: await describeError(res) };
        const body = (await res.json()) as { day?: unknown; links?: ApiLink[] };
        const links = Array.isArray(body.links) ? body.links.slice(0, MAX_ITEMS).map(normLink) : [];
        return {
          status: "succeeded",
          output: { day: body.day != null ? clean(body.day, CAP.day) : null, links },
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
