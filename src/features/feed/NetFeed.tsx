// NetFeed — la portada: el ARCHIVO COMPLETO de despachos paginado de 10 en 10,
// con la paleta COMPLETA de tags. La barra de búsqueda filtra el feed in situ
// (fuzzy GLOBAL sobre toda la BD) y, además, Ctrl/Cmd+K abre el PANEL de
// búsqueda (overlay terminal) para saltar a un enlace. El estado (búsqueda, tag,
// página) vive en la URL (deep-linking); cada enlace tiene permalink, favicon y
// fecha relativa. Navegación con teclado: ◂▸ páginas, j/k cursor, ⏎ abre.
import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { api, type LinkItem, type Tag } from "../../lib/api";
import { readUrlState, writeUrlState, linkPermalink } from "../../lib/urlState";
import { relTime } from "../../lib/relTime";
import { useReducedMotion } from "../../lib/useReducedMotion";
import { useKeyboardShortcut } from "../../lib/useKeyboardShortcut";
import { ConsoleFrame } from "../../components/fx/ConsoleFrame";
import { ConsoleStatusBar } from "../../components/fx/ConsoleStatusBar";
import { CommandPalette } from "../../components/fx/CommandPalette";
import { NeonSign, type NeonFlicker } from "../../components/fx/NeonSign";
import { GlitchText, type GlitchTrigger } from "../../components/fx/GlitchText";
import { Favicon } from "../../components/Favicon";
import styles from "./NetFeed.module.css";

const BRAND = "Netfeed Salmorejo";
/** Tamaño de página: el feed muestra 10 enlaces por página (paginado 10 en 10). */
const PAGE_SIZE = 10;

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
  const initial = useRef(readUrlState()).current;

  const [allLinks, setAllLinks] = useState<LinkItem[]>([]);
  const [allTags, setAllTags] = useState<Tag[]>([]);
  const [activeTag, setActiveTag] = useState<string | null>(initial.tag);
  const [page, setPage] = useState(initial.page);
  const [cursor, setCursor] = useState(-1);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  // En móvil la paleta de tags vive plegada bajo el botón FILTROS (se exprime
  // el real estate). En desktop el CSS la muestra siempre, ignorando este flag.
  const [filtersOpen, setFiltersOpen] = useState(false);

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

  // Recuento de enlaces por tag (sobre todo el corpus) para los chips.
  const tagCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of allLinks) for (const t of l.tags) m.set(t.label, (m.get(t.label) ?? 0) + 1);
    return m;
  }, [allLinks]);

  // El feed navega TODO el archivo (orden cronológico inverso), filtrado sólo
  // por tag. La BÚSQUEDA vive en el panel (overlay): la abre Ctrl+K o la barra.
  const filtered = useMemo(
    () => (activeTag ? allLinks.filter((l) => l.tags.some((t) => t.label === activeTag)) : allLinks),
    [allLinks, activeTag],
  );

  // Al cambiar el tag, vuelve a la primera página y resetea el cursor.
  useEffect(() => {
    setPage(0);
    setCursor(-1);
  }, [activeTag]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const pageStart = safePage * PAGE_SIZE;
  const visible = useMemo(
    () => filtered.slice(pageStart, pageStart + PAGE_SIZE),
    [filtered, pageStart],
  );
  const rowFx = useMemo(() => rollRowFx(visible), [visible]);
  const safeCursor = cursor < 0 ? -1 : Math.min(cursor, visible.length - 1);

  // Sincroniza el estado con la URL (deep-linking), sin ensuciar el historial.
  useEffect(() => {
    writeUrlState({ q: "", tag: activeTag, page: safePage });
  }, [activeTag, safePage]);

  // Permalink de entrada (?link=…): salta a la página del enlace y lo resalta.
  const linkApplied = useRef(false);
  useEffect(() => {
    if (linkApplied.current || allLinks.length === 0) return;
    linkApplied.current = true;
    if (!initial.link) return;
    const idx = allLinks.findIndex((l) => l.id === initial.link);
    if (idx < 0) return;
    setActiveTag(null);
    setPage(Math.floor(idx / PAGE_SIZE));
    setHighlightId(initial.link);
  }, [allLinks, initial.link]);

  // Resalta + hace scroll al enlace del permalink; el resalte se desvanece.
  useEffect(() => {
    if (!highlightId) return;
    const el = document.getElementById(`l-${highlightId}`);
    el?.scrollIntoView({ block: "center", behavior: reduced ? "auto" : "smooth" });
    const t = setTimeout(() => setHighlightId(null), 2800);
    return () => clearTimeout(t);
  }, [highlightId, safePage, reduced]);

  const canPrev = safePage > 0;
  const canNext = safePage < pageCount - 1;
  const goPage = (next: number) => {
    setPage(Math.min(Math.max(next, 0), pageCount - 1));
    setCursor(-1);
  };

  const toggleTag = (label: string) => setActiveTag((cur) => (cur === label ? null : label));

  const copyPermalink = (id: string) => {
    try {
      void navigator.clipboard?.writeText(linkPermalink(id));
    } catch {
      /* clipboard no disponible: la URL igual queda en el botón (title) */
    }
    setCopiedId(id);
    setTimeout(() => setCopiedId((c) => (c === id ? null : c)), 1400);
  };

  // Atajos globales (ignorados al escribir): ◂/▸ y h/l páginas, j/k cursor,
  // ⏎ abre el enlace enfocado, "/" enfoca la búsqueda, Esc limpia.
  const live = useRef({ canPrev, canNext, visible, cursor: safeCursor });
  live.current = { canPrev, canNext, visible, cursor: safeCursor };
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
            setCursor(-1);
          }
          break;
        case "ArrowRight":
        case "l":
          if (s.canNext) {
            e.preventDefault();
            setPage((p) => p + 1);
            setCursor(-1);
          }
          break;
        case "j":
          e.preventDefault();
          setCursor((c) => Math.min((c < 0 ? -1 : c) + 1, s.visible.length - 1));
          break;
        case "k":
          e.preventDefault();
          setCursor((c) => Math.max((c < 0 ? 0 : c) - 1, 0));
          break;
        case "Enter": {
          const target = s.visible[s.cursor];
          if (s.cursor >= 0 && target) {
            e.preventDefault();
            window.open(target.url, "_blank", "noopener,noreferrer");
          }
          break;
        }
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
  }, []);

  // Mantén el cursor enfocado a la vista al navegar con j/k.
  useEffect(() => {
    if (safeCursor < 0) return;
    const row = visible[safeCursor];
    if (row) document.getElementById(`l-${row.id}`)?.scrollIntoView({ block: "nearest" });
  }, [safeCursor, visible]);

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
          ariaLabel: "Abrir panel de búsqueda (Ctrl+K)",
        }}
        footer={
          <ConsoleStatusBar
            pill={{ label: "NETFEED" }}
            prompt="$"
            meta={statusMeta}
            hints="/ busca · j/k ⏎ · ◂ ▸ páginas · esc limpia"
            scope={{ wave: "composite", tone: "accent" }}
          />
        }
      >
        <div class={styles.feedBody}>
          {/* ───────── page nav + search ───────── */}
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

            {/* La barra de búsqueda dispara el MISMO panel que Ctrl+K. */}
            <div class={styles.searchWrap} onClick={() => setPaletteOpen(true)}>
              <span class={styles.searchPrompt} aria-hidden="true">
                ⌕
              </span>
              <input
                class={styles.search}
                type="search"
                readOnly
                placeholder="buscar en todo el archivo…  ( / )"
                onFocus={() => setPaletteOpen(true)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  setPaletteOpen(true);
                }}
                aria-label="Abrir panel de búsqueda (Ctrl+K)"
              />
              <span class={styles.searchKbd} aria-hidden="true">
                ⌘K
              </span>
            </div>
          </div>

          {/* ───────── tag filter chips (TODA la paleta, con recuento) ─────────
              En móvil van plegados bajo FILTROS; en desktop el CSS los muestra
              siempre y oculta el botón. */}
          {allTags.length > 0 && (
            <div class={styles.filterSection}>
              <button
                type="button"
                class={`${styles.filterToggle} ${filtersOpen ? styles.filterToggleOn : ""}`}
                onClick={() => setFiltersOpen((o) => !o)}
                aria-expanded={filtersOpen}
                aria-controls="netfeed-tags"
              >
                <span class={styles.filterIcon} aria-hidden="true">
                  ▤
                </span>
                FILTROS
                {activeTag && (
                  <span class={styles.filterBadge}>· {activeTag}</span>
                )}
                <span class={styles.filterCaret} aria-hidden="true">
                  {filtersOpen ? "▴" : "▾"}
                </span>
              </button>
              <div
                id="netfeed-tags"
                class={`${styles.tagGroup} ${filtersOpen ? styles.tagGroupOpen : ""}`}
                role="group"
                aria-label="Filtrar por tag"
              >
                <button
                  type="button"
                  class={`${styles.tagChip} ${activeTag === null ? styles.tagOn : ""}`}
                  onClick={() => setActiveTag(null)}
                >
                  ✦ TODO · {allLinks.length}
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
                    <span class={styles.tagCount}> · {tagCounts.get(t.label) ?? 0}</span>
                  </button>
                ))}
              </div>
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
                      id={`l-${link.id}`}
                      class={[
                        styles.row,
                        rowFx.interfere.has(link.id) ? styles.interference : "",
                        i === safeCursor ? styles.rowCursor : "",
                        link.id === highlightId ? styles.rowHighlight : "",
                      ]
                        .filter(Boolean)
                        .join(" ")}
                      style={{ ["--mks-i" as string]: i }}
                    >
                      <span class={styles.rank}>{String(pageStart + i + 1).padStart(2, "0")}</span>
                      <div class={styles.main}>
                        <a class={styles.title} href={link.url} target="_blank" rel="noreferrer">
                          <Favicon domain={link.domain} class={styles.favicon} />
                          {!reduced && rowFx.glitch.has(link.id) ? (
                            <GlitchText text={link.title} trigger={rowFx.triggers[link.id] ?? "interval"} />
                          ) : (
                            link.title
                          )}
                          <span class={styles.domain}>({link.domain})</span>
                        </a>
                        {link.summary && <p class={styles.summary}>{link.summary}</p>}
                        <div class={styles.metaRow}>
                          <time class={styles.linkDate} dateTime={link.day} title={link.day}>
                            ▤ {relTime(link.day)}
                          </time>
                          <button
                            type="button"
                            class={styles.permalink}
                            onClick={() => copyPermalink(link.id)}
                            title="Copiar enlace permanente"
                            aria-label="Copiar enlace permanente"
                          >
                            {copiedId === link.id ? "✓ copiado" : "# enlace"}
                          </button>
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
