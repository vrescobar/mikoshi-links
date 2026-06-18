// Generación del feed RSS 2.0 a partir de los enlaces (estilo agregador HN).
// Server-side: aquí sí tenemos la entidad completa (createdAt incluido). El feed
// expone los N enlaces más recientes para seguir el archivo desde un lector.
import type { LinkWithTags } from "../domain/entities";

const FEED_TITLE = "Netfeed Salmorejo";
const FEED_DESC = "Enlaces compartidos en el grupo IA y Sistemas — una página por día, agregados estilo Hacker News.";
/** Cuántos enlaces (los más recientes) entran en el feed. */
export const FEED_LIMIT = 50;

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** Sólo emitimos URLs http(s) en el feed: `esc()` neutraliza el XML pero no el
 *  esquema; un `javascript:`/`data:` en <link> podría activarse en lectores que
 *  rendericen el item como ancla. Defensa en profundidad (la escritura ya valida). */
function safeUrl(u: string): string {
  return /^https?:\/\//i.test(u) ? u : "";
}

/** 'YYYY-MM-DD' → RFC-1123 (formato pubDate válido para RSS). Mediodía UTC
 *  para que el día no se desplace por zona horaria. */
function pubDate(day: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? new Date(0).toUTCString() : d.toUTCString();
}

/** Construye el XML RSS 2.0. `base` es el origen público (https://host). */
export function buildRssXml(links: LinkWithTags[], base: string, nowUtc: string): string {
  const items = links
    .map((l) => {
      const cats = l.tags.map((t) => `      <category>${esc(t.label)}</category>`).join("\n");
      const desc = l.summary ? `\n      <description>${esc(l.summary)}</description>` : "";
      const url = safeUrl(l.url);
      return [
        "    <item>",
        `      <title>${esc(l.title)}</title>`,
        url ? `      <link>${esc(url)}</link>` : "",
        `      <guid isPermaLink="false">${esc(l.id)}</guid>`,
        `      <pubDate>${pubDate(l.day)}</pubDate>`,
        `      <source url="${esc(base)}/">${esc(FEED_TITLE)}</source>`,
        desc,
        cats ? "\n" + cats : "",
        "    </item>",
      ]
        .filter(Boolean)
        .join("\n");
    })
    .join("\n");

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    "  <channel>",
    `    <title>${esc(FEED_TITLE)}</title>`,
    `    <link>${esc(base)}/</link>`,
    `    <description>${esc(FEED_DESC)}</description>`,
    "    <language>es</language>",
    `    <lastBuildDate>${nowUtc}</lastBuildDate>`,
    `    <atom:link href="${esc(base)}/feed.xml" rel="self" type="application/rss+xml" />`,
    items,
    "  </channel>",
    "</rss>",
    "",
  ].join("\n");
}
