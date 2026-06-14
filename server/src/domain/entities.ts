// Tipos de dominio compartidos por el backend. Espejan el esquema de
// server/migrations/001_init.sql. La SPA reexporta las formas de respuesta de
// la API (no estos tipos crudos) desde src/lib/api.ts.

/** Tag libre con color propio (estilo NetFeed: color + glifo opcional). */
export interface Tag {
  id: string;
  label: string;
  /** Hex '#rrggbb'. */
  color: string;
  glyph: string | null;
  createdAt: string;
}

/** Una noticia/enlace. Pertenece a un único día (`day`). */
export interface Link {
  id: string;
  title: string;
  url: string;
  /** Host derivado de `url`, p.ej. "lobste.rs". */
  domain: string;
  /** 'YYYY-MM-DD' — eje de la paginación diaria. */
  day: string;
  summary: string | null;
  sortRank: number;
  createdAt: string;
  updatedAt: string;
}

/** Noticia con sus tags resueltos — forma que consume la portada. */
export interface LinkWithTags extends Link {
  tags: Tag[];
}

/** Un día con noticias (una página del feed). */
export interface FeedDay {
  /** 'YYYY-MM-DD'. */
  day: string;
  links: LinkWithTags[];
}
