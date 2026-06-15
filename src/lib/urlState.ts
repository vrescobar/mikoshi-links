// Estado del feed sincronizado con la URL (deep-linking): búsqueda, tag activo y
// página viven en el query string, así refrescar o compartir conserva la vista.
// `feed` es la RUTA del artículo abierto, relativa a /feed: "<día>/<slug>.md".
// La URL corresponde 1:1 con el fichero del VFS que se carga (?feed=<día>/<slug>.md).
export interface FeedUrlState {
  q: string;
  tag: string | null;
  /** 0-based en memoria; en la URL se escribe 1-based (más amable). */
  page: number;
  /** Ruta del artículo abierto (param ?feed=), o un uuid si llega del viejo ?link=. */
  feed: string | null;
}

/** Codifica una ruta de feed para la URL conservando las "/" legibles (sólo se
 *  escapa lo imprescindible de cada segmento; slugs y días ya son URL-safe). */
function encodeFeed(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}
function decodeFeed(raw: string): string {
  return raw
    .split("/")
    .map((s) => {
      try {
        return decodeURIComponent(s);
      } catch {
        return s;
      }
    })
    .join("/");
}

/** Query string para el artículo abierto: ?feed=<ruta codificada>. */
export function feedQuery(path: string): string {
  return `?feed=${encodeFeed(path)}`;
}

export function readUrlState(): FeedUrlState {
  if (typeof window === "undefined") return { q: "", tag: null, page: 0, feed: null };
  const p = new URLSearchParams(window.location.search);
  const pageRaw = Number.parseInt(p.get("page") ?? "1", 10);
  // ?feed=<día>/<slug>.md es el esquema actual; ?link=<uuid> se acepta por compat.
  const feed = p.get("feed");
  const legacyLink = p.get("link");
  return {
    q: p.get("q") ?? "",
    tag: p.get("tag"),
    page: Number.isFinite(pageRaw) && pageRaw > 1 ? pageRaw - 1 : 0,
    feed: feed ? decodeFeed(feed) : legacyLink,
  };
}

/** Escribe el estado de ÍNDICE en la URL sin ensuciar el historial (replaceState).
 *  La ficha de artículo no pasa por aquí: la sincroniza osRuntime con ?feed= y
 *  pushState (para que «atrás» del navegador vuelva al índice). */
export function writeUrlState(s: { q: string; tag: string | null; page: number }): void {
  if (typeof window === "undefined") return;
  const p = new URLSearchParams();
  if (s.q) p.set("q", s.q);
  if (s.tag) p.set("tag", s.tag);
  if (s.page > 0) p.set("page", String(s.page + 1));
  const qs = p.toString();
  window.history.replaceState(null, "", qs ? `?${qs}` : window.location.pathname);
}

/** URL absoluta para compartir un artículo (permalink), por su ruta de feed. */
export function linkPermalink(feedPath: string): string {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  return `${origin}/${feedQuery(feedPath)}`;
}
