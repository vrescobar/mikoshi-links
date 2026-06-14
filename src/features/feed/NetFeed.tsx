// NetFeed — la portada: una PÁGINA POR DÍA de noticias, con búsqueda difusa y
// tags coloreados. Adaptado del surface NetFeed de ~/projects/mikoshi-design
// (React → Preact), SIN las columnas de puntos (PTS) ni comentarios (⌗): aquí
// no hay usuarios. Se conserva el lenguaje visual (CRT, neón, cascade).
//
// STUB de scaffolding: estructura + estado + carga de datos contra src/lib/api.ts,
// con estado vacío. La implementación rica (teclado j/k, glitch aleatorio,
// brackets HUD, navegación de días pulida) está descrita en TASKS.md (épica D).
import { useEffect, useMemo, useState } from "preact/hooks";
import { api, type LinkItem } from "../../lib/api";
import { fuzzySearch, makeFuse } from "../../lib/fuzzy";
import { CRTSurface } from "../../components/fx/CRTSurface";
import { NeonSign } from "../../components/fx/NeonSign";
import { GlitchText } from "../../components/fx/GlitchText";
import styles from "./NetFeed.module.css";

export function NetFeed() {
  const [day, setDay] = useState<string | null>(null);
  const [links, setLinks] = useState<LinkItem[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Carga del día (o el más reciente si day === null).
  useEffect(() => {
    let alive = true;
    setLoading(true);
    api
      .links(day ?? undefined)
      .then((feed) => {
        if (!alive) return;
        setDay(feed.day ?? day);
        setLinks(feed.links ?? []);
        setError(null);
      })
      .catch((e: unknown) => alive && setError(String(e)))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [day]);

  const fuse = useMemo(() => makeFuse(links), [links]);
  const visible = useMemo(() => fuzzySearch(fuse, query), [fuse, query]);

  return (
    <CRTSurface>
      <div class={styles.shell}>
        <header class={styles.head}>
          <NeonSign as="h1" text="mikoshi · links" tone="accent" />
          {day && <span class={styles.day}>{day}</span>}
          <input
            class={styles.search}
            type="search"
            placeholder="/ buscar…"
            value={query}
            onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
            aria-label="Búsqueda difusa"
          />
        </header>

        {/* TODO(impl): controles ◂/▸ de navegación entre días (épica D). */}

        {loading && <p class={styles.note}>cargando despachos…</p>}
        {error && <p class={styles.note}>error: {error}</p>}
        {!loading && !error && visible.length === 0 && (
          <p class={styles.note}>sin noticias todavía — mikoshi aún no ha publicado nada.</p>
        )}

        <ol class={styles.list}>
          {visible.map((link, i) => (
            <li
              key={link.id}
              class={styles.row}
              style={{ ["--mks-i" as string]: i }}
            >
              <span class={styles.rank}>{i + 1}</span>
              <div class={styles.dispatch}>
                <a class={styles.title} href={link.url} target="_blank" rel="noreferrer">
                  <GlitchText text={link.title} />
                </a>
                <span class={styles.domain}>{link.domain}</span>
                <span class={styles.tags}>
                  {link.tags.map((t) => (
                    <span
                      key={t.id}
                      class={styles.tag}
                      style={{ ["--tag-color" as string]: t.color }}
                      title={t.label}
                    >
                      {t.glyph ? `${t.glyph} ` : ""}
                      {t.label}
                    </span>
                  ))}
                </span>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </CRTSurface>
  );
}
