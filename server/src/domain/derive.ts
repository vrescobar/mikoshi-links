// Derivaciones puras de dominio (sin BD): host a partir de la url y color por
// defecto para un tag nuevo sin color explícito.

/** Host normalizado de una url (sin `www.`), p.ej. "lobste.rs". */
export function domainFromUrl(url: string): string {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host.replace(/^www\./, "");
  } catch {
    return "";
  }
}

// Parámetros de querystring sin valor informativo: tracking de campañas y
// click-ids. Se eliminan al canonicalizar para que la misma noticia compartida
// con distinto tracking no cuente como dos enlaces distintos.
const TRACKING_PARAMS =
  /^(utm_[a-z_]+|fbclid|gclid|gbraid|wbraid|dclid|msclkid|yclid|mc_eid|mc_cid|igshid|ref|ref_src|ref_url|spm|_hsenc|_hsmi|s_cid|cmpid)$/i;

/**
 * URL canónica para DEDUPLICAR (no para mostrar). Normaliza host (minúsculas,
 * sin `www.`), descarta el fragmento `#...` y los parámetros de tracking, ordena
 * el resto del query para estabilidad, y quita el slash final del path. Es
 * determinista e idempotente: `canonicalUrl(canonicalUrl(x)) === canonicalUrl(x)`.
 * Si la url no parsea, cae a una normalización textual mínima para no perder el
 * de-dup en casos degenerados.
 */
export function canonicalUrl(raw: string): string {
  try {
    const u = new URL(raw.trim());
    u.hostname = u.hostname.toLowerCase().replace(/^www\./, "");
    u.hash = "";
    const kept = [...u.searchParams.entries()].filter(([k]) => !TRACKING_PARAMS.test(k));
    kept.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    u.search = "";
    for (const [k, v] of kept) u.searchParams.append(k, v);
    if (u.pathname.length > 1) u.pathname = u.pathname.replace(/\/+$/, "");
    return u.toString();
  } catch {
    return raw
      .trim()
      .toLowerCase()
      .replace(/#.*$/, "")
      .replace(/\/+$/, "");
  }
}

// Paleta neón derivada de los tokens de diseño (theme.tokens.css). Se usa sólo
// como fallback determinista cuando mikoshi crea un tag sin indicar color.
const DEFAULT_PALETTE = [
  "#5eead4", // accent teal-cyan
  "#67e8f9", // secondary electric cyan
  "#f0abfc", // tertiary cyber magenta
  "#ff5a72", // danger hot red-pink
  "#facc15", // warn amber
  "#86efac", // ok green
  "#7ee8ff", // info cyan
  "#fca5f1", // soft magenta
] as const;

/** Color hex determinista para un label (mismo label → mismo color). */
export function colorForLabel(label: string): string {
  let hash = 0;
  for (let i = 0; i < label.length; i++) {
    hash = (hash * 31 + label.charCodeAt(i)) >>> 0;
  }
  return DEFAULT_PALETTE[hash % DEFAULT_PALETTE.length];
}
