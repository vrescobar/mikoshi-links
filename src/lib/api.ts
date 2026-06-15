// Cliente tipado de la API PÚBLICA (lectura). La SPA llama exclusivamente aquí;
// nunca hace fetch suelto desde un componente. La escritura (admin) NO vive en
// el cliente del navegador — sólo mikoshi la usa por Bearer (ver server admin).

/** Tag con color/glifo (espejo de server/src/domain/entities.ts). */
export interface Tag {
  id: string;
  label: string;
  color: string;
  glyph: string | null;
}

/** Noticia con tags resueltos. */
export interface LinkItem {
  id: string;
  title: string;
  url: string;
  domain: string;
  day: string;
  summary: string | null;
  tags: Tag[];
  /** Metadata bibliográfica (presente en todas las respuestas; la ficha
   *  dedicada la muestra). Opcional en el tipo por compat con respuestas viejas. */
  sortRank?: number;
  /** ISO-8601 — cuándo se archivó / se actualizó por última vez. */
  createdAt?: string;
  updatedAt?: string;
}

export interface FeedDay {
  day: string;
  links: LinkItem[];
}

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(path, { headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`${path} → HTTP ${res.status}`);
  return (await res.json()) as T;
}

// TODO(impl): tipar contra las respuestas reales cuando los handlers existan.
/** Conteos globales (boot sequence): total de links y de días con contenido. */
export interface Stats {
  links: number;
  days: number;
}

export const api = {
  days: () => getJson<{ days: string[] }>("/api/days"),
  links: (day?: string) =>
    getJson<FeedDay>(`/api/links${day ? `?day=${encodeURIComponent(day)}` : ""}`),
  /** Todas las noticias (todos los días) — para la búsqueda fuzzy global. */
  allLinks: () => getJson<{ links: LinkItem[] }>("/api/links/all"),
  /** Ficha dedicada de un enlace (toda la metadata). 404 ⇒ lanza. */
  link: (id: string) => getJson<{ link: LinkItem }>(`/api/links/${encodeURIComponent(id)}`),
  tags: () => getJson<{ tags: Tag[] }>("/api/tags"),
  stats: () => getJson<Stats>("/api/stats"),
};
