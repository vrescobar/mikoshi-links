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
import type { Waveform } from "../../components/fx/Oscilloscope";
import { CommandPalette } from "../../components/fx/CommandPalette";
import { NeonSign, type NeonFlicker } from "../../components/fx/NeonSign";
import { GlitchText, type GlitchTrigger } from "../../components/fx/GlitchText";
import { Favicon } from "../../components/Favicon";
import { useShell } from "../shell/MikoshiShell";
import styles from "./NetFeed.module.css";

const BRAND = "Netfeed Salmorejo";
/** Tamaño de página: el feed muestra 10 enlaces por página (paginado 10 en 10). */
const PAGE_SIZE = 10;
/** El osciloscopio rota de figura en CADA cambio de página (indexado por pulse). */
const FEED_WAVES: Waveform[] = ["composite", "sine", "square", "sawtooth", "triangle", "pulse"];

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

/** ISO-8601 → 'YYYY-MM-DD HH:MM UTC' (determinista, sin depender del locale). */
function fmtTs(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

export function NetFeed() {
  const reduced = useReducedMotion();
  const initial = useRef(readUrlState()).current;

  // Easter egg: el prompt "$" del footer (o la tecla `) abre la micro-shell, y
  // si la orden `scope` fijó una figura, el osciloscopio del footer la respeta.
  const { openTerminal, scopeOverride, viewIntent } = useShell();
  useKeyboardShortcut("`", openTerminal, { skipWhenTyping: true });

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
  // FICHA dedicada: id del enlace abierto (o null = portada). Vive en la URL
  // como ?link=id (deep-linking). El título sigue abriendo la web; la fecha y
  // el glifo ▤ de cada fila — y la búsqueda — abren esta ficha.
  const [selectedId, setSelectedId] = useState<string | null>(initial.link);
  // Nonce de "recarga": sube en cada cambio de página. Dispara el latigazo del
  // osciloscopio y el barrido de refresco del tubo (señal de datos nuevos).
  const [pulse, setPulse] = useState(0);
  // El scroll vive en la "pantalla" del ConsoleFrame; este ref deja subir arriba
  // al pasar de página o abrir una ficha.
  const bodyRef = useRef<HTMLDivElement>(null);

  const scrollBodyTop = useCallback(() => {
    bodyRef.current?.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
  }, [reduced]);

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

  // PUENTE shell→GUI (E2): cuando una orden de la shell fija un `display`
  // (article-index|display, filter…|display, open…), reflejamos esa vista en el
  // estado del feed. Es el primer cable del modelo "la shell ES la web"; la
  // unificación total de los handlers llega en E4.
  useEffect(() => {
    if (!viewIntent) return;
    if (viewIntent.view === "article") {
      setSelectedId(viewIntent.link.id);
    } else {
      setSelectedId(null);
      setActiveTag(viewIntent.tag);
      setPage(viewIntent.page);
    }
  }, [viewIntent]);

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

  // Sincroniza el estado del FEED con la URL (replaceState, sin ensuciar el
  // historial). La URL de la FICHA la gestionan open/closeDetail con pushState
  // (para que "atrás" del navegador funcione), así que aquí no la tocamos.
  useEffect(() => {
    if (selectedId) return;
    writeUrlState({ q: "", tag: activeTag, page: safePage });
  }, [activeTag, safePage, selectedId]);

  // Botón atrás/adelante del navegador: la URL es la fuente de verdad. Lee
  // ?link=… (ficha) o tag/page (portada) y reconcilia el estado.
  useEffect(() => {
    const onPop = () => {
      const s = readUrlState();
      setSelectedId(s.link);
      setActiveTag(s.tag);
      setPage(s.page);
      if (s.link) bodyRef.current?.scrollTo({ top: 0, behavior: "auto" });
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // Permalink de entrada (?link=…): abre la ficha. Si el id no existe en el
  // corpus (enlace viejo/borrado), cae a la portada.
  const linkChecked = useRef(false);
  useEffect(() => {
    if (linkChecked.current || allLinks.length === 0) return;
    linkChecked.current = true;
    if (selectedId && !allLinks.some((l) => l.id === selectedId)) setSelectedId(null);
  }, [allLinks, selectedId]);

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
    const clamped = Math.min(Math.max(next, 0), pageCount - 1);
    if (clamped !== safePage) {
      setPulse((p) => p + 1);
      scrollBodyTop();
    }
    setPage(clamped);
    setCursor(-1);
  };

  const toggleTag = (label: string) => setActiveTag((cur) => (cur === label ? null : label));

  // ───────── ficha dedicada (detalle) ─────────
  const selected = useMemo(
    () => (selectedId ? allLinks.find((l) => l.id === selectedId) ?? null : null),
    [allLinks, selectedId],
  );
  const viewingDetail = selectedId !== null;
  const selectedIndex = useMemo(
    () => (selectedId ? allLinks.findIndex((l) => l.id === selectedId) : -1),
    [allLinks, selectedId],
  );

  const openDetail = useCallback((id: string) => {
    setPaletteOpen(false);
    setSelectedId(id);
    // PUSH (no replace) para que el botón "atrás" del navegador vuelva al feed.
    window.history.pushState({ view: "detail" }, "", `?link=${encodeURIComponent(id)}`);
    bodyRef.current?.scrollTo({ top: 0, behavior: "auto" });
  }, []);

  const closeDetail = useCallback(() => {
    if (!selectedId) return;
    setHighlightId(selectedId);
    // Si llegamos a la ficha desde dentro de la app (pushState), delegamos en el
    // historial: "atrás" del navegador y este botón quedan simétricos y el
    // listener popstate sincroniza el estado.
    const st = window.history.state as { view?: string } | null;
    if (st?.view === "detail") {
      window.history.back();
      return;
    }
    // Entrada directa por deep-link (?link=…): no hay feed detrás; cae a la
    // portada y la lleva a la página que contiene el enlace.
    setSelectedId(null);
    const idx = filtered.findIndex((l) => l.id === selectedId);
    if (idx >= 0) setPage(Math.floor(idx / PAGE_SIZE));
  }, [selectedId, filtered]);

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
  // ⏎ abre el enlace enfocado (web), "i" abre su ficha, "/" busca, Esc limpia.
  // En la ficha, Esc vuelve a la portada y la navegación del feed se desactiva.
  const live = useRef({ canPrev, canNext, visible, cursor: safeCursor, viewingDetail, closeDetail });
  live.current = { canPrev, canNext, visible, cursor: safeCursor, viewingDetail, closeDetail };
  useEffect(() => {
    const bumpPage = (delta: number) => {
      setPulse((p) => p + 1);
      bodyRef.current?.scrollTo({ top: 0, behavior: "auto" });
      setPage((p) => Math.max(p + delta, 0));
      setCursor(-1);
    };
    const onKey = (e: KeyboardEvent) => {
      const t = e.target;
      if (t instanceof HTMLElement && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) {
        if (e.key === "Escape") (t as HTMLInputElement).blur();
        return;
      }
      const s = live.current;
      // En la ficha dedicada sólo escuchamos Esc (volver). El resto del control
      // del feed (páginas/cursor) no aplica aquí.
      if (s.viewingDetail) {
        if (e.key === "Escape") {
          e.preventDefault();
          s.closeDetail();
        }
        return;
      }
      switch (e.key) {
        case "ArrowLeft":
        case "h":
          if (s.canPrev) {
            e.preventDefault();
            bumpPage(-1);
          }
          break;
        case "ArrowRight":
        case "l":
          if (s.canNext) {
            e.preventDefault();
            bumpPage(1);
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
        case "i": {
          // Abre la ficha del enlace enfocado por el cursor j/k.
          const target = s.visible[s.cursor];
          if (s.cursor >= 0 && target) {
            e.preventDefault();
            openDetail(target.id);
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
  }, [openDetail]);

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

  // Osciloscopio del footer: por defecto rota con la página (pulse); si la shell
  // fijó una figura con `scope`, esa manda. El ping combina ambos nonces.
  const scopePing = pulse + (scopeOverride?.ping ?? 0);
  // El afford del easter egg: "$_" clickable (glifo + caret parpadeante) que abre
  // la shell. Objetivo de toque amplio; descubrimiento sutil pero alcanzable.
  const shellAfford = (
    <button
      type="button"
      class={styles.shellAfford}
      onClick={openTerminal}
      title="abrir shell ( ` )"
      aria-label="Abrir la shell"
    >
      <span class={styles.shellAffordGlyph} aria-hidden="true">
        $
      </span>
      <span class={styles.shellAffordCaret} aria-hidden="true" />
    </button>
  );

  // El navegador de páginas (◂ pág ▸) se dibuja arriba y, repetido, al FINAL de
  // la lista tras hacer scroll. `bottom` sólo cambia algún matiz visual.
  const renderPager = (bottom: boolean) => (
    <div class={`${styles.dayNav} ${bottom ? styles.dayNavBottom : ""}`}>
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
  );

  return (
    <>
      <ConsoleFrame
        bodyRef={bodyRef}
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
        brandSub={
          viewingDetail
            ? `FICHA${selected ? ` · ${selected.domain}` : ""}`
            : `ARCHIVO · ${allLinks.length} ENLACES`
        }
        meta={
          viewingDetail
            ? [
                { key: "reg", value: selectedIndex >= 0 ? `#${selectedIndex + 1}` : "—" },
                { key: "de", value: allLinks.length, optional: true },
              ]
            : [
                { key: "pág", value: `${safePage + 1}/${pageCount}` },
                { key: "señales", value: filtered.length, optional: true },
              ]
        }
        command={{
          label: "⌘K BUSCAR",
          onTrigger: () => setPaletteOpen(true),
          ariaLabel: "Abrir panel de búsqueda (Ctrl+K)",
        }}
        footer={
          viewingDetail ? (
            <ConsoleStatusBar
              pill={{ label: "FICHA", tone: "secondary" }}
              prompt=""
              meta={selected ? `cat ${selected.domain}` : "—"}
              hints="esc vuelve al archivo"
              scope={{ wave: scopeOverride?.wave ?? "sine", tone: "tertiary", ping: scopePing }}
            >
              {shellAfford}
            </ConsoleStatusBar>
          ) : (
            <ConsoleStatusBar
              pill={{ label: "NETFEED" }}
              prompt=""
              meta={statusMeta}
              hints="/ busca · j/k ⏎ · i ficha · ◂ ▸ páginas · esc limpia"
              scope={{
                wave: scopeOverride?.wave ?? FEED_WAVES[pulse % FEED_WAVES.length],
                tone: "accent",
                ping: scopePing,
              }}
            >
              {shellAfford}
            </ConsoleStatusBar>
          )
        }
      >
        {viewingDetail ? (
          renderDetail()
        ) : (
        <div class={styles.feedBody}>
          {/* Barrido de refresco del tubo al pasar de página (señal de datos
              nuevos). Re-monta por `key={pulse}` para re-disparar la animación. */}
          {!reduced && <div key={pulse} class={styles.reloadFlash} aria-hidden="true" />}
          {/* ───────── page nav + search ───────── */}
          <div class={styles.controls}>
            {renderPager(false)}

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
                        {link.summary && (
                          <button
                            type="button"
                            class={styles.summary}
                            onClick={() => openDetail(link.id)}
                            title="Ver ficha dedicada (toda la metadata)"
                          >
                            {link.summary}
                          </button>
                        )}
                        <div class={styles.metaRow}>
                          {/* La fecha (con su glifo ▤) abre la FICHA dedicada —
                              el título de arriba sigue yendo a la web externa. */}
                          <button
                            type="button"
                            class={styles.linkDate}
                            onClick={() => openDetail(link.id)}
                            title={`${link.day} · ver ficha`}
                            aria-label={`Ver ficha de "${link.title}"`}
                          >
                            <span class={styles.dateGlyph} aria-hidden="true">▤</span> {relTime(link.day)}
                          </button>
                          <button
                            type="button"
                            class={styles.fichaBtn}
                            onClick={() => openDetail(link.id)}
                            title="Ver ficha dedicada (toda la metadata)"
                            aria-label="Ver ficha dedicada"
                          >
                            ◳ ficha
                          </button>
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

          {/* ───────── pager inferior (tras scroll) ───────── */}
          {visible.length > 0 && pageCount > 1 && (
            <div class={styles.bottomNav}>
              <span class={styles.bottomRule} aria-hidden="true">// FIN DE PÁGINA {safePage + 1}/{pageCount}</span>
              {renderPager(true)}
            </div>
          )}
        </div>
        )}
      </ConsoleFrame>
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        links={allLinks}
        onSelect={openDetail}
      />
    </>
  );

  // ───────── render de la FICHA dedicada (toda la metadata de la BD) ─────────
  function renderDetail() {
    return (
      <div class={styles.detail}>
        {/* Re-disparo del barrido al entrar en la ficha. */}
        {!reduced && <div key={`d-${selectedId}`} class={styles.reloadFlash} aria-hidden="true" />}

        <div class={styles.detailBar}>
          <button type="button" class={styles.backBtn} onClick={closeDetail}>
            ◂ ARCHIVO
          </button>
          <span class={styles.detailKbd} aria-hidden="true">esc</span>
        </div>

        {!selected && !loading && (
          <p class={styles.note}>// FICHA NO ENCONTRADA — el enlace pudo borrarse del archivo.</p>
        )}

        {selected && (
          <article class={styles.dossier}>
            <span class={styles.bracketTL} aria-hidden="true" />
            <span class={styles.bracketBR} aria-hidden="true" />

            <header class={styles.dossierHead}>
              <div class={styles.dossierEyebrow}>
                <Favicon domain={selected.domain} class={styles.favicon} />
                <span class={styles.dossierDomain}>{selected.domain}</span>
                {selectedIndex >= 0 && (
                  <span class={styles.dossierIdx}>
                    · REG {String(selectedIndex + 1).padStart(3, "0")}/{allLinks.length}
                  </span>
                )}
              </div>
              <h1 class={styles.dossierTitle}>
                {!reduced ? <GlitchText text={selected.title} trigger="interval" /> : selected.title}
              </h1>
              <a class={styles.openExt} href={selected.url} target="_blank" rel="noreferrer">
                ABRIR ORIGINAL <span aria-hidden="true">↗</span>
              </a>
            </header>

            {selected.summary && (
              <section class={styles.dossierSection}>
                <h2 class={styles.dossierLabel}>RESUMEN</h2>
                <p class={styles.dossierSummary}>{selected.summary}</p>
              </section>
            )}

            <section class={styles.dossierSection}>
              <h2 class={styles.dossierLabel}>METADATA</h2>
              <dl class={styles.metaGrid}>
                <div class={styles.metaCell}>
                  <dt class={styles.metaCellKey}>URL</dt>
                  <dd class={styles.metaCellVal}>
                    <a class={styles.urlVal} href={selected.url} target="_blank" rel="noreferrer">
                      {selected.url}
                    </a>
                  </dd>
                </div>
                <div class={styles.metaCell}>
                  <dt class={styles.metaCellKey}>DOMINIO</dt>
                  <dd class={styles.metaCellVal}>{selected.domain}</dd>
                </div>
                <div class={styles.metaCell}>
                  <dt class={styles.metaCellKey}>COMPARTIDO</dt>
                  <dd class={styles.metaCellVal}>
                    <time dateTime={selected.day}>
                      {selected.day} · {relTime(selected.day)}
                    </time>
                  </dd>
                </div>
                {selected.createdAt && (
                  <div class={styles.metaCell}>
                    <dt class={styles.metaCellKey}>ARCHIVADO</dt>
                    <dd class={styles.metaCellVal}>{fmtTs(selected.createdAt)}</dd>
                  </div>
                )}
                {selected.updatedAt && selected.updatedAt !== selected.createdAt && (
                  <div class={styles.metaCell}>
                    <dt class={styles.metaCellKey}>ACTUALIZADO</dt>
                    <dd class={styles.metaCellVal}>{fmtTs(selected.updatedAt)}</dd>
                  </div>
                )}
                {typeof selected.sortRank === "number" && (
                  <div class={styles.metaCell}>
                    <dt class={styles.metaCellKey}>ORDEN/DÍA</dt>
                    <dd class={styles.metaCellVal}>{selected.sortRank}</dd>
                  </div>
                )}
                <div class={styles.metaCell}>
                  <dt class={styles.metaCellKey}>ID</dt>
                  <dd class={`${styles.metaCellVal} ${styles.idVal}`}>{selected.id}</dd>
                </div>
              </dl>
            </section>

            {selected.tags.length > 0 && (
              <section class={styles.dossierSection}>
                <h2 class={styles.dossierLabel}>TAGS</h2>
                <div class={styles.tags}>
                  {selected.tags.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      class={styles.tag}
                      style={{ ["--tag-color" as string]: t.color }}
                      onClick={() => {
                        setActiveTag(t.label);
                        setSelectedId(null);
                      }}
                      title={`Ver archivo de ${t.label}`}
                    >
                      {t.glyph ? `${t.glyph} ` : ""}
                      {t.label}
                    </button>
                  ))}
                </div>
              </section>
            )}

            <div class={styles.dossierFoot}>
              <button
                type="button"
                class={styles.permalink}
                onClick={() => copyPermalink(selected.id)}
                title="Copiar enlace permanente a esta ficha"
              >
                {copiedId === selected.id ? "✓ permalink copiado" : "# copiar permalink"}
              </button>
            </div>
          </article>
        )}
      </div>
    );
  }
}
