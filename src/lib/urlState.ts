// Estado del feed sincronizado con la URL (deep-linking): búsqueda, tag activo y
// página viven en el query string, así refrescar o compartir conserva la vista.
// `link` es un permalink de entrada (un enlace concreto del archivo).
export interface FeedUrlState {
  q: string;
  tag: string | null;
  /** 0-based en memoria; en la URL se escribe 1-based (más amable). */
  page: number;
  link: string | null;
}

export function readUrlState(): FeedUrlState {
  if (typeof window === "undefined") return { q: "", tag: null, page: 0, link: null };
  const p = new URLSearchParams(window.location.search);
  const pageRaw = Number.parseInt(p.get("page") ?? "1", 10);
  return {
    q: p.get("q") ?? "",
    tag: p.get("tag"),
    page: Number.isFinite(pageRaw) && pageRaw > 1 ? pageRaw - 1 : 0,
    link: p.get("link"),
  };
}

/** Escribe el estado en la URL sin ensuciar el historial (replaceState). Si
 *  `link` está presente, la vista es la FICHA dedicada y la URL colapsa a
 *  `?link=id` (la portada — q/tag/page — se omite). */
export function writeUrlState(s: { q: string; tag: string | null; page: number; link?: string | null }): void {
  if (typeof window === "undefined") return;
  const p = new URLSearchParams();
  if (s.link) {
    p.set("link", s.link);
  } else {
    if (s.q) p.set("q", s.q);
    if (s.tag) p.set("tag", s.tag);
    if (s.page > 0) p.set("page", String(s.page + 1));
  }
  const qs = p.toString();
  window.history.replaceState(null, "", qs ? `?${qs}` : window.location.pathname);
}

/** URL absoluta para compartir un enlace concreto del archivo (permalink). */
export function linkPermalink(id: string): string {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  return `${origin}/?link=${encodeURIComponent(id)}`;
}
