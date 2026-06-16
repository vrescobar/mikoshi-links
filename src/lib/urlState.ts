// Estado del feed sincronizado con la URL (deep-linking): búsqueda, tag activo y
// página viven en el query string, así refrescar o compartir conserva la vista.
// `display` es la RUTA del fichero abierto en el CRT (param ?display=), y equivale
// a teclear `display <ruta>`: la URL corresponde 1:1 con lo que la orden carga.
export interface FeedUrlState {
  /** Búsqueda difusa activa (param ?search=; compat con el viejo ?q=). */
  search: string;
  tag: string | null;
  /** 0-based en memoria; en la URL se escribe 1-based (más amable). */
  page: number;
  /** Ruta del fichero abierto en el CRT (param ?display=). Equivale a `display <ruta>`.
   *  Por compat acepta también el viejo ?feed=<ruta> y ?link=<uuid>. */
  display: string | null;
}

/** Codifica una ruta para la URL conservando las "/" legibles (sólo se escapa lo
 *  imprescindible de cada segmento; días y slugs ya son URL-safe). */
function encodePath(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}
function decodePath(raw: string): string {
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

/** Query string para el fichero abierto en el CRT: ?display=<ruta codificada>. */
export function displayQuery(path: string): string {
  return `?display=${encodePath(path)}`;
}

export function readUrlState(): FeedUrlState {
  if (typeof window === "undefined") return { search: "", tag: null, page: 0, display: null };
  const p = new URLSearchParams(window.location.search);
  const pageRaw = Number.parseInt(p.get("page") ?? "1", 10);
  // ?display=<ruta> es el esquema actual; ?feed=<ruta> y ?link=<uuid> son compat.
  const displayRaw = p.get("display") ?? p.get("feed");
  const legacyLink = p.get("link");
  return {
    search: p.get("search") ?? p.get("q") ?? "",
    tag: p.get("tag"),
    page: Number.isFinite(pageRaw) && pageRaw > 1 ? pageRaw - 1 : 0,
    display: displayRaw ? decodePath(displayRaw) : legacyLink,
  };
}

/** Escribe el estado de ÍNDICE en la URL sin ensuciar el historial (replaceState).
 *  Las vistas de fichero (ficha/visor) no pasan por aquí: las sincroniza osRuntime
 *  con ?display= y pushState (para que «atrás» del navegador vuelva al índice). */
export function writeUrlState(s: { search: string | null; tag: string | null; page: number }): void {
  if (typeof window === "undefined") return;
  const p = new URLSearchParams();
  if (s.search) p.set("search", s.search);
  if (s.tag) p.set("tag", s.tag);
  if (s.page > 0) p.set("page", String(s.page + 1));
  const qs = p.toString();
  window.history.replaceState(null, "", qs ? `?${qs}` : window.location.pathname);
}

/** URL absoluta para compartir un fichero del CRT (permalink), por su ruta. */
export function linkPermalink(path: string): string {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  return `${origin}/${displayQuery(path)}`;
}
