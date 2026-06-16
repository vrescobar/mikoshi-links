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

/** Una "foto" del easter egg de ~/photos (espejo de server fragments.ts). */
export interface Fragment {
  id: string;
  name: string;
  bytes: number;
}

// Clave de des-ofuscación XOR — DEBE coincidir con server/src/http/fragments.ts.
const XOR_KEY = "netfeed::silverhand::soulkiller";

/** Revierte el XOR de un base64 ofuscado y devuelve base64 limpio (el PNG real).
 *  Se rehace en trozos para no reventar la pila con String.fromCharCode. */
function deobfuscate(b64: string): string {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i) ^ XOR_KEY.charCodeAt(i % XOR_KEY.length);
  }
  let out = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    out += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(out);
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
  /** Manifiesto de fragmentos (fotos de ~/photos): sólo nombres+ids. */
  fragments: () => getJson<{ items: Fragment[] }>("/api/fragments"),
  /** Descarga un fragmento (datagrama XML ofuscado) y lo revierte a un data: URL
   *  de imagen PNG en memoria. Lanza si el id no existe o el datagrama es ilegible. */
  fragmentData: async (id: string): Promise<string> => {
    const res = await fetch(`/api/fragments/${encodeURIComponent(id)}`, {
      headers: { accept: "application/xml" },
    });
    if (!res.ok) throw new Error(`/api/fragments/${id} → HTTP ${res.status}`);
    const xml = await res.text();
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    if (doc.querySelector("parsererror")) throw new Error("fragmento ilegible");
    const shard = doc.querySelector("shard")?.textContent?.trim();
    if (!shard) throw new Error("fragmento vacío");
    return `data:image/png;base64,${deobfuscate(shard)}`;
  },
};
