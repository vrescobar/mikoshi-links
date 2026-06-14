// Búsqueda difusa (fuzzy) en cliente, sobre el set del día (pequeño). Atajo `/`
// para enfocar, estilo NetFeed. Fuse.js pondera título > dominio > tags > resumen.
//
// Si el corpus crece y la búsqueda debe ser cross-día, se añade FTS5
// server-side y un endpoint /api/search (ver TASKS.md). De momento, cliente.
import Fuse from "fuse.js";
import type { LinkItem } from "./api";

const FUSE_OPTIONS: ConstructorParameters<typeof Fuse<LinkItem>>[1] = {
  includeScore: true,
  threshold: 0.4,
  ignoreLocation: true,
  keys: [
    { name: "title", weight: 0.6 },
    { name: "domain", weight: 0.25 },
    { name: "tags.label", weight: 0.15 },
    // Cuerpo de la noticia (el texto real del tweet/artículo vive aquí). Peso
    // bajo: un match en el título debe seguir rankeando por encima de uno que
    // sólo aparece en el resumen. Fuse ignora los `summary: null` sin romper.
    { name: "summary", weight: 0.1 },
  ],
};

export function makeFuse(items: LinkItem[]): Fuse<LinkItem> {
  return new Fuse(items, FUSE_OPTIONS);
}

export function fuzzySearch(fuse: Fuse<LinkItem>, query: string): LinkItem[] {
  const q = query.trim();
  if (!q) return fuse.getIndex().docs as LinkItem[];
  return fuse.search(q).map((r) => r.item);
}
