// NetFeed — la portada: el ARCHIVO COMPLETO de despachos paginado de 10 en 10
// (ya no día a día), con la paleta COMPLETA de tags. La búsqueda difusa GLOBAL
// (toda la BD) vive en el PANEL de búsqueda (overlay terminal), que se abre al
// hacer clic en la barra de búsqueda o con Ctrl/Cmd+K. Cada fila muestra la
// fecha en que se compartió el enlace. Adaptado del surface NetFeed de
// ~/projects/mikoshi-design (React → Preact), SIN columnas de puntos (PTS),
// comentarios (⌗) ni hilos. Lenguaje visual: CRT, neón, glitch por fila, etc.
import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { api, type LinkItem, type Tag } from "../../lib/api";
import { useReducedMotion } from "../../lib/useReducedMotion";
import { useKeyboardShortcut } from "../../lib/useKeyboardShortcut";
import { ConsoleFrame } from "../../components/fx/ConsoleFrame";
import { ConsoleStatusBar } from "../../components/fx/ConsoleStatusBar";
import { CommandPalette } from "../../components/fx/CommandPalette";
import { NeonSign, type NeonFlicker } from "../../components/fx/NeonSign";
import { GlitchText, type GlitchTrigger } from "../../components/fx/GlitchText";
import styles from "./NetFeed.module.css";

const BRAND = "Netfeed Salmorejo";
/** Tamaño de página: el feed muestra 10 enlaces por página (paginado 10 en 10). */
const PAGE_SIZE = 10;

/** Corrupción por-fila: unos pocos enlaces con glitch RGB, otros con un barrido
 *  de "interferencia". Aleatorio en cada carga, pero todo es animación que
 *  colapsa bajo prefers-reduced-motion. */
interface RowFx {
  glitch: Set<string>;
  interfere: Set<string>;
  triggers: Record<string, GlitchTrigger>;
}

function rollRowFx(links: LinkItem[]): RowFx {
  const glitch = new Set<string>();
  const interfere = new Set<string>();
  const triggers: Record<string, GlitchTrigger> = {};
  for (const l of links) {
    const r = Math.random();
    if (r < 0.22) {
      glitch.add(l.id);
      triggers[l.id] = Math.random() < 0.3 ? "always" : "interval";
    } else if (r < 0.38) {
      interfere.add(l.id);
    }
  }
  // Garantiza al menos un enlace corrupto para dar sabor.
  if (glitch.size === 0 && links.length > 0) {
    const pick = links[Math.floor(Math.random() * links.length)]!;
    glitch.add(pick.id);
    triggers[pick.id] = "interval";
  }
  return { glitch, interfere, triggers };
}

/** El rótulo neón estrena un patrón de fallo en cada carga: hum o tubo muerto. */
function rollNeon(text: string): { flicker: NeonFlicker; broken: number[] } {
  const flicker: NeonFlicker = Math.random() < 0.5 ? "unstable" : "subtle";
  const broken: number[] = [];
  for (let i = 0; i < text.length; i += 1) {
    if (text.charAt(i) !== " " && Math.random() < 0.14) broken.push(i);
  }
  return { flicker, broken };
}

export function NetFeed() {
  const reduced = useReducedMotion();
  // Corpus completo (todos los días) + paleta completa de tags, cargados una vez.
  const [allLinks, setAllLinks] = useState<LinkItem[]>([]);
  const [allTags, setAllTags] = useState<Tag[]>([]);
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);

  // Abre el PANEL de búsqueda (overlay terminal): con Ctrl/Cmd+K o al hacer clic
  // en la barra de búsqueda. skipWhenTyping:false para que funcione siempre.
  const openPalette = useCallback((e?: KeyboardEvent) => {
    e?.preventDefault();
    setPaletteOpen(true);
  }, []);
  useKeyboardShortcut("mod+k", openPalette, { skipWhenTyping: false });

  // Carga única: TODO el archivo de enlaces + la paleta completa de tags.
  useEffect(() => {
    let alive = true;
    Promise.all([api.allLinks(), api.tags()])
      .then(([feed, tagsRes]) => {
        if (!alive) return;
        setAllLinks(feed.links ?? []);
        setAllTags(tagsRes.tags ?? []);
        setError(null);
      })
      .catch((e: unknown) => alive && setError(String(e)))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, []);

  const neon = useMemo(() => rollNeon(BRAND), []);

  // El feed navega TODO el archivo (filtrado sólo por tag); la búsqueda fuzzy
  // global vive en el panel (CommandPalette).
  const filtered = useMemo(
    () => (activeTag ? allLinks.filter((l) => l.tags.some((t) => t.label === activeTag)) : allLinks),
    [allLinks, activeTag],
  );

  // Al cambiar el tag, vuelve a la primera página.
  useEffect(() => {
    setPage(0);
  }, [activeTag]);

  // Paginado de 10 en 10. `safePage` se mantiene en rango aunque el filtro encoja.
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const pageStart = safePage * PAGE_SIZE;
  const visible = useMemo(
    () => filtered.slice(pageStart, pageStart + PAGE_SIZE),
    [filtered, pageStart],
  );
  const rowFx = useMemo(() => rollRowFx(visible), [visible]);

  const canPrev = safePage > 0;
  const canNext = safePage < pageCount - 1;
  const goPage = (next: number) => {
    setPage(Math.min(Math.max(next, 0), pageCount - 1));
  };

  const toggleTag = (label: string) => setActiveTag((cur) => (cur === label ? null : label));

  // Atajos globales (ignorados al escribir): ◂/▸ páginas, "/" abre búsqueda,
  // Esc limpia el filtro de tag.
  const live = useRef({ page: safePage, canPrev, canNext });
  live.current = { page: safePage, canPrev, canNext };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target;
      if (t instanceof HTMLElement && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) {
        if (e.key === "Escape") (t as HTMLInputElement).blur();
        return;
      }
      const s = live.current;
      switch (e.key) {
        case "ArrowLeft":
        case "h":
          if (s.canPrev) {
            e.preventDefault();
            setPage((p) => Math.max(p - 1, 0));
          }
          break;
        case "ArrowRight":
        case "l":
          if (s.canNext) {
            e.preventDefault();
            setPage((p) => p + 1);
          }
          break;
        case "/":
          e.preventDefault();
          setPaletteOpen(true);
          break;
        case "Escape":
          setActiveTag(null);
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // Vinculado una vez: los handlers leen estado fresco vía live.current.
  }, []);

  const empty = !loading && allLinks.length === 0;
  const statusMeta = `pág ${safePage + 1}/${pageCount} · ${filtered.length} SEÑALES${
    activeTag ? " · FILTRADO" : ""
  }`;

  return (
    <>
      <ConsoleFrame
        brand={
          <NeonSign
            as="span"
            class={styles.brand}
            text={BRAND}
            tone="accent"
            flicker={neon.flicker}
            brokenLetters={neon.broken}
          />
        }
        brandSub={`ARCHIVO · ${allLinks.length} ENLACES`}
        meta={[
          { key: "pág", value: `${safePage + 1}/${pageCount}` },
          { key: "señales", value: filtered.length, optional: true },
        ]}
        command={{
          label: "⌘K BUSCAR",
          onTrigger: () => setPaletteOpen(true),
          ariaLabel: "Abrir búsqueda (Ctrl+K)",
        }}
        footer={
          <ConsoleStatusBar
            pill={{ label: "NETFEED" }}
            prompt="$"
            meta={statusMeta}
            hints="⌘K busca · ◂ ▸ páginas · esc limpia"
            scope={{ wave: "composite", tone: "accent" }}
          />
        }
      >
        <div class={styles.feedBody}>
          {/* ───────── page nav + search launcher ───────── */}
          <div class={styles.controls}>
            <div class={styles.dayNav}>
              <button
                type="button"
                class={styles.dayBtn}
                onClick={() => goPage(safePage - 1)}
                disabled={!canPrev}
                aria-label="Página anterior"
              >
                ◂
              </button>
              <span class={styles.dayLabel}>
                <span class={styles.dayDate}>pág {safePage + 1}</span>
                <span class={styles.dayIndex}>
                  {safePage + 1}/{pageCount} · 10/pág
                </span>
              </span>
              <button
                type="button"
                class={styles.dayBtn}
                onClick={() => goPage(safePage + 1)}
                disabled={!canNext}
                aria-label="Página siguiente"
              >
                ▸
              </button>
            </div>

            {/* La barra de búsqueda es un disparador: al hacer clic / enfocar
                abre el PANEL de búsqueda (overlay terminal). */}
            <div class={styles.searchWrap}>
              <span class={styles.searchPrompt} aria-hidden="true">
                ⌕
              </span>
              <input
                class={styles.search}
                type="search"
                readOnly
                placeholder="buscar en todo el archivo…  (⌘K)"
                onFocus={() => setPaletteOpen(true)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  setPaletteOpen(true);
                }}
                aria-label="Abrir búsqueda (Ctrl+K)"
              />
            </div>
          </div>

          {/* ───────── tag filter chips (TODA la paleta) ───────── */}
          {allTags.length > 0 && (
            <div class={styles.tagGroup} role="group" aria-label="Filtrar por tag">
              <button
                type="button"
                class={`${styles.tagChip} ${activeTag === null ? styles.tagOn : ""}`}
                onClick={() => setActiveTag(null)}
              >
                ✦ TODO
              </button>
              {allTags.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  class={`${styles.tagChip} ${activeTag === t.label ? styles.tagOn : ""}`}
                  style={{ ["--tag-color" as string]: t.color }}
                  aria-pressed={activeTag === t.label}
                  onClick={() => toggleTag(t.label)}
                >
                  {t.glyph ? `${t.glyph} ` : ""}
                  {t.label}
                </button>
              ))}
            </div>
          )}

          {/* ───────── estados ───────── */}
          {loading && <p class={styles.note}>cargando despachos…</p>}
          {error && <p class={styles.note}>error: {error}</p>}
          {empty && <p class={styles.note}>sin noticias todavía — mikoshi aún no ha publicado nada.</p>}
          {!loading && !error && !empty && visible.length === 0 && (
            <p class={styles.note}>// SIN SEÑAL EN ESTE CANAL</p>
          )}

          {/* ───────── neon table ───────── */}
          {visible.length > 0 && (
            <div class={styles.tableWrap}>
              <span class={styles.bracketTL} aria-hidden="true" />
              <span class={styles.bracketBR} aria-hidden="true" />
              <div class={styles.table}>
                <div class={styles.head} aria-hidden="true">
                  <span class={styles.hRank}>#</span>
                  <span class={styles.hMain}>DESPACHO</span>
                </div>
                <ol class={styles.list}>
                  {visible.map((link, i) => (
                    <li
                      key={link.id}
                      class={`${styles.row} ${rowFx.interfere.has(link.id) ? styles.interference : ""}`}
                      style={{ ["--mks-i" as string]: i }}
                    >
                      <span class={styles.rank}>{String(pageStart + i + 1).padStart(2, "0")}</span>
                      <div class={styles.main}>
                        <a class={styles.title} href={link.url} target="_blank" rel="noreferrer">
                          {!reduced && rowFx.glitch.has(link.id) ? (
                            <GlitchText text={link.title} trigger={rowFx.triggers[link.id] ?? "interval"} />
                          ) : (
                            link.title
                          )}
                          <span class={styles.domain}>({link.domain})</span>
                        </a>
                        {link.summary && <p class={styles.summary}>{link.summary}</p>}
                        <div class={styles.metaRow}>
                          <time class={styles.linkDate} dateTime={link.day}>
                            ▤ {link.day}
                          </time>
                          {link.tags.length > 0 && (
                            <div class={styles.tags}>
                              {link.tags.map((t) => (
                                <button
                                  key={t.id}
                                  type="button"
                                  class={`${styles.tag} ${activeTag === t.label ? styles.tagActive : ""}`}
                                  style={{ ["--tag-color" as string]: t.color }}
                                  onClick={() => toggleTag(t.label)}
                                  title={`Filtrar por ${t.label}`}
                                >
                                  {t.glyph ? `${t.glyph} ` : ""}
                                  {t.label}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    </li>
                  ))}
                </ol>
              </div>
            </div>
          )}
        </div>
      </ConsoleFrame>
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} links={allLinks} />
    </>
  );
}
