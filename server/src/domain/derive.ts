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
