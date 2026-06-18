// NetFeed — la portada, ahora dirigida por la shell. El viewport (índice o
// ficha) se renderiza desde el `viewIntent` que fija la orden `display`; CADA
// interacción (paginar, filtrar por tag, abrir ficha, permalink) despacha su
// comando por el kernel. El footer es la consola TTY inline: escribe abajo y la
// salida aparece bajo el feed. El estado (tag/página/ficha) vive en el runtime
// del OS y se sincroniza con la URL allí (deep-linking). Navegación por teclado:
// ◂▸ h/l páginas, j/k cursor, ⏎ abre el original, i ficha, //⌘K busca, ` consola.
import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { api, type LinkItem } from "../../lib/api";
import { GlitchImage } from "../../components/fx/GlitchImage";
import { relTime } from "../../lib/relTime";
import { useReducedMotion } from "../../lib/useReducedMotion";
import { useKeyboardShortcut } from "../../lib/useKeyboardShortcut";
import { ConsoleFrame } from "../../components/fx/ConsoleFrame";
import type { Waveform } from "../../components/fx/Oscilloscope";
import type { BootLine } from "../../components/fx/BootSequence";
import { CommandPalette } from "../../components/fx/CommandPalette";
import { NeonSign, type NeonFlicker } from "../../components/fx/NeonSign";
import { GlitchText, type GlitchTrigger } from "../../components/fx/GlitchText";
import { Favicon } from "../../components/Favicon";
import { useShell } from "../shell/MikoshiShell";
import { Console } from "../shell/Console";
import { BootScreen } from "../shell/BootScreen";
import styles from "./NetFeed.module.css";

const BRAND = "Netfeed Salmorejo";
/** Tamaño de página: el feed muestra 10 enlaces por página (paginado 10 en 10). */
const PAGE_SIZE = 10;
/** El boot se muestra SIEMPRE la primera visita (flag en localStorage) y, después,
 *  sólo con un 10% de probabilidad. reboot/soulkiller lo fuerzan aparte. */
const BOOT_FLAG = "nsp:booted";
const BOOT_REPLAY_CHANCE = 0.1;

/** Longitud máxima del resumen en las tarjetas del índice, para que queden
 *  compactas. La ficha dedicada lo muestra ENTERO; aquí se recorta. */
const SUMMARY_MAX = 160;
/** Recorta el resumen en el último espacio antes del límite y añade elipsis. */
function truncateSummary(text: string): string {
  if (text.length <= SUMMARY_MAX) return text;
  const slice = text.slice(0, SUMMARY_MAX);
  const cut = slice.lastIndexOf(" ");
  return `${(cut > SUMMARY_MAX * 0.6 ? slice.slice(0, cut) : slice).trimEnd()}…`;
}

/** href seguro para un enlace de la BD: sólo http(s). Si la url trae un esquema
 *  activo (javascript:/data:/file:), devuelve "#" en vez de renderizarlo como
 *  destino. Defensa en profundidad (la escritura ya valida el esquema). */
function safeHref(url: string): string {
  return /^https?:\/\//i.test(url) ? url : "#";
}

function decideInitialBoot(): boolean {
  try {
    const booted = localStorage.getItem(BOOT_FLAG) === "1";
    if (!booted) {
      localStorage.setItem(BOOT_FLAG, "1");
      return true; // primera visita: siempre arranca con el boot
    }
    return Math.random() < BOOT_REPLAY_CHANCE;
  } catch {
    // almacenamiento no disponible: muéstralo (comportamiento de primera vez)
    return true;
  }
}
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

/** Carga un fragmento (foto cifrada) y lo pinta en un GlitchImage. Mientras
 *  descifra muestra un marco "descifrando"; si falla, SIGNAL LOST. El `key` del
 *  padre re-monta esto por foto → el glitch="random-feed" se re-tira en cada display. */
function ImageStage({ fragmentId, name }: { fragmentId: string; name: string }) {
  const [state, setState] = useState<{ src?: string; error?: boolean }>({});
  useEffect(() => {
    let alive = true;
    setState({});
    api
      .fragmentData(fragmentId)
      .then((src) => {
        if (alive) setState({ src });
      })
      .catch(() => {
        if (alive) setState({ error: true });
      });
    return () => {
      alive = false;
    };
  }, [fragmentId]);

  if (state.error) {
    return <GlitchImage broken aspectRatio="3 / 4" caption={`// ${name} · SIN PORTADORA`} />;
  }
  if (!state.src) {
    return (
      <GlitchImage glitch="interval" intensity="low" aspectRatio="3 / 4" caption={`// ${name} · DESCIFRANDO DATAGRAMA…`}>
        <span class={styles.decoding}>DESCIFRANDO…</span>
      </GlitchImage>
    );
  }
  return (
    <GlitchImage
      src={state.src}
      alt={name}
      glitch="random-feed"
      fit="contain"
      aspectRatio="3 / 4"
      caption={`// ${name}`}
    />
  );
}

export function NetFeed() {
  const reduced = useReducedMotion();
  // El OS es la fuente de verdad: la vista, la consola y el corpus salen de aquí.
  const { dispatch, viewIntent, consoleLines, clearConsole, complete, cwd, scopeOverride, corpus, tags, osReady, osError, rev, bootReplay, authPrompt, submitAuth } =
    useShell();

  // Estado puramente local de la GUI (no afecta a la shell).
  const [cursor, setCursor] = useState(-1);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const consoleInputRef = useRef<HTMLInputElement>(null);

  // ───────── la Máquina: el CRT es el monitor; el boot vive DENTRO del tubo ─────
  // booting = arrancando (pantalla de boot sobre el viewport). El boot SÓLO ocurre
  // al cargar la web y con reboot/soulkiller (bootReplay). `crt off` apaga el tubo
  // y `crt on` lo re-enciende DONDE ESTABA (sin re-arrancar).
  const [booting, setBooting] = useState(decideInitialBoot);
  const [extraLines, setExtraLines] = useState<BootLine[]>([]);
  const lastReplayTok = useRef(0);
  useEffect(() => {
    if (!bootReplay || bootReplay.token === lastReplayTok.current) return;
    lastReplayTok.current = bootReplay.token;
    setExtraLines(bootReplay.extraLines);
    setBooting(true);
  }, [bootReplay]);
  const onBootDone = useCallback(() => {
    setBooting(false);
    setExtraLines([]);
  }, []);

  const focusConsole = useCallback(() => consoleInputRef.current?.focus(), []);
  useKeyboardShortcut("`", focusConsole, { skipWhenTyping: true });
  const openPalette = useCallback((e?: KeyboardEvent) => {
    e?.preventDefault();
    setPaletteOpen(true);
  }, []);
  useKeyboardShortcut("mod+k", openPalette, { skipWhenTyping: false });

  const neon = useMemo(() => rollNeon(BRAND), []);

  // ───────── vista derivada del viewIntent ─────────
  const detail = viewIntent?.view === "article" ? viewIntent.link : null;
  const viewingDetail = viewIntent?.view === "article";
  // Visor de texto genérico: cualquier fichero del VFS que `display` cargó y que
  // no es ni feed ni ficha (p. ej. /etc/motd, all.md, un .json). Siempre con vuelta.
  const textView = viewIntent?.view === "text" ? viewIntent : null;
  const viewingText = viewIntent?.view === "text";
  // Visor de imágenes (easter egg ~/photos) y su "404" (signal-lost). Ambos son
  // modales con vuelta al archivo, igual que la ficha.
  const imageView = viewIntent?.view === "image" ? viewIntent : null;
  const viewingImage = viewIntent?.view === "image";
  const signalView = viewIntent?.view === "signal-lost" ? viewIntent : null;
  const viewingSignalLost = viewIntent?.view === "signal-lost";
  const indexLinks = viewIntent?.view === "index" ? viewIntent.links : [];
  const activeTag = viewIntent?.view === "index" ? viewIntent.tag : null;
  const activeQuery = viewIntent?.view === "index" ? viewIntent.query : null;
  const page = viewIntent?.view === "index" ? viewIntent.page : 0;
  const pageCount = Math.max(1, Math.ceil(indexLinks.length / PAGE_SIZE));
  const safePage = Math.min(Math.max(page, 0), pageCount - 1);
  const pageStart = safePage * PAGE_SIZE;
  const visible = useMemo(
    () => indexLinks.slice(pageStart, pageStart + PAGE_SIZE),
    [indexLinks, pageStart],
  );
  const rowFx = useMemo(() => rollRowFx(visible), [visible]);
  const safeCursor = cursor < 0 ? -1 : Math.min(cursor, visible.length - 1);

  const tagCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of corpus) for (const t of l.tags) m.set(t.label, (m.get(t.label) ?? 0) + 1);
    return m;
  }, [corpus]);

  const selectedIndex = useMemo(
    () => (detail ? corpus.findIndex((l) => l.id === detail.id) : -1),
    [corpus, detail],
  );

  const loading = !osReady && !osError;
  const empty = osReady && corpus.length === 0;
  const canPrev = safePage > 0;
  const canNext = safePage < pageCount - 1;

  // ───────── handlers: cada interacción despacha su comando ─────────
  const toggleTag = useCallback(
    (label: string) =>
      dispatch(activeTag === label ? "unfilter | display" : `filter --tag "${label}" | display`),
    [dispatch, activeTag],
  );
  const openDetail = useCallback(
    (id: string) => {
      setPaletteOpen(false);
      dispatch(`open ${id}`);
    },
    [dispatch],
  );
  const closeDetail = useCallback(() => {
    if (detail) setHighlightId(detail.id);
    dispatch("back");
  }, [detail, dispatch]);
  const copyPermalink = useCallback(
    (id: string) => {
      // `link` imprime el permalink ?display=… y `xclip` lo copia (Unix-fiel).
      dispatch(`link ${id} | xclip`);
      setCopiedId(id);
      setTimeout(() => setCopiedId((c) => (c === id ? null : c)), 1400);
    },
    [dispatch],
  );

  // Al cambiar de vista (nonce rev), sube arriba la "pantalla".
  useEffect(() => {
    bodyRef.current?.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
  }, [rev, reduced]);

  // Al cambiar el tag/página, resetea el cursor.
  useEffect(() => {
    setCursor(-1);
  }, [activeTag, safePage]);

  // Resalta + hace scroll al enlace tras volver de la ficha; se desvanece.
  useEffect(() => {
    if (!highlightId) return;
    const el = document.getElementById(`l-${highlightId}`);
    el?.scrollIntoView({ block: "center", behavior: reduced ? "auto" : "smooth" });
    const t = setTimeout(() => setHighlightId(null), 2800);
    return () => clearTimeout(t);
  }, [highlightId, safePage, reduced]);

  // Atajos globales (ignorados al escribir). En la ficha sólo Esc (volver).
  const inModalView = viewingDetail || viewingText || viewingImage || viewingSignalLost;
  const live = useRef({ canPrev, canNext, visible, cursor: safeCursor, inModalView, closeDetail, dispatch });
  live.current = { canPrev, canNext, visible, cursor: safeCursor, inModalView, closeDetail, dispatch };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target;
      if (t instanceof HTMLElement && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) {
        if (e.key === "Escape") (t as HTMLInputElement).blur();
        return;
      }
      const s = live.current;
      // Ficha, texto, imagen y signal-lost son modales: sólo Esc (vuelve al archivo).
      if (s.inModalView) {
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
            s.dispatch("prev");
          }
          break;
        case "ArrowRight":
        case "l":
          if (s.canNext) {
            e.preventDefault();
            s.dispatch("next");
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
            s.dispatch(`links "${target.url}"`);
          }
          break;
        }
        case "i": {
          const target = s.visible[s.cursor];
          if (s.cursor >= 0 && target) {
            e.preventDefault();
            s.dispatch(`open ${target.id}`);
          }
          break;
        }
        case "/":
          e.preventDefault();
          setPaletteOpen(true);
          break;
        case "Escape":
          s.dispatch("unfilter | display");
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Mantén el cursor a la vista al navegar con j/k.
  useEffect(() => {
    if (safeCursor < 0) return;
    const row = visible[safeCursor];
    if (row) document.getElementById(`l-${row.id}`)?.scrollIntoView({ block: "nearest" });
  }, [safeCursor, visible]);

  const scopePing = rev + (scopeOverride?.ping ?? 0);
  const scopeWave = scopeOverride?.wave ?? FEED_WAVES[safePage % FEED_WAVES.length] ?? "pulse";
  const basename = (p: string) => p.split("/").filter(Boolean).pop() ?? p;
  const textName = textView ? basename(textView.path) : "";
  const pillText = viewingImage
    ? `IMG · ${imageView?.name ?? ""}`
    : viewingSignalLost
      ? `SIGNAL LOST · ${signalView ? basename(signalView.path) : ""}`
      : viewingText
        ? `VISOR · ${textName}`
        : viewingDetail
          ? `FICHA${detail ? ` · ${detail.domain}` : ""}`
          : `NETFEED · ${safePage + 1}/${pageCount}`;
  const hints = inModalView
    ? "esc vuelve · `back`"
    : "/ busca · j/k ⏎ · i ficha · ◂ ▸ · ` consola";

  const consoleFooter = (
    <Console
      lines={consoleLines}
      dispatch={(s) => dispatch(s)}
      clearConsole={clearConsole}
      scopeWave={scopeWave}
      scopePing={scopePing}
      cwd={cwd}
      pill={pillText}
      hints={hints}
      inputRef={consoleInputRef}
      authPrompt={authPrompt}
      submitAuth={submitAuth}
      complete={complete}
    />
  );

  const renderPager = (bottom: boolean) => (
    <div class={`${styles.dayNav} ${bottom ? styles.dayNavBottom : ""}`}>
      <button
        type="button"
        class={styles.dayBtn}
        onClick={() => dispatch("prev")}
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
        onClick={() => dispatch("next")}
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
          viewingImage
            ? `IMG · ${imageView?.name ?? ""}`
            : viewingSignalLost
              ? "SIN PORTADORA"
              : viewingText
                ? `VISOR · ${textName}`
                : viewingDetail
                  ? `FICHA${detail ? ` · ${detail.domain}` : ""}`
                  : `ARCHIVO · ${corpus.length} ENLACES`
        }
        meta={
          viewingImage
            ? [{ key: "img", value: imageView?.name ?? "" }]
            : viewingSignalLost
              ? [{ key: "feed", value: "—" }]
              : viewingText
                ? [
                    { key: "fichero", value: textName },
                    { key: "líneas", value: textView?.lines.length ?? 0, optional: true },
                  ]
                : viewingDetail
                  ? [
                      { key: "reg", value: selectedIndex >= 0 ? `#${selectedIndex + 1}` : "—" },
                      { key: "de", value: corpus.length, optional: true },
                    ]
                  : [
                      { key: "pág", value: `${safePage + 1}/${pageCount}` },
                      { key: "señales", value: indexLinks.length, optional: true },
                      {
                        key: "rss",
                        // Anuncio discreto del feed: un enlace real a /feed.xml (lo
                        // detectan los lectores; right-click/arrastrar funciona). Se
                        // oculta primero en pantallas estrechas (optional).
                        value: (
                          <a
                            class={styles.rssLink}
                            href="/feed.xml"
                            target="_blank"
                            rel="noopener noreferrer"
                            title="Suscríbete al feed RSS"
                          >
                            ⤓ feed
                          </a>
                        ),
                        optional: true,
                      },
                    ]
        }
        command={{
          label: "⌘K BUSCAR",
          onTrigger: () => setPaletteOpen(true),
          ariaLabel: "Abrir panel de búsqueda (Ctrl+K)",
        }}
        footer={consoleFooter}
        overlay={booting ? <BootScreen extraLines={extraLines} onDone={onBootDone} /> : null}
      >
        {viewingImage ? (
          renderImageViewer()
        ) : viewingSignalLost ? (
          renderSignalLost()
        ) : viewingText ? (
          renderTextViewer()
        ) : viewingDetail ? (
          renderDetail()
        ) : (
          <div class={styles.feedBody}>
            {!reduced && <div key={rev} class={styles.reloadFlash} aria-hidden="true" />}
            {/* ───────── page nav + search ───────── */}
            <div class={styles.controls}>
              {renderPager(false)}
              <div class={styles.searchWrap} onClick={() => setPaletteOpen(true)}>
                <span class={styles.searchPrompt} aria-hidden="true">
                  ⌕
                </span>
                <input
                  class={styles.search}
                  type="search"
                  readOnly
                  value={activeQuery ?? ""}
                  placeholder="buscar en todo el archivo…  ( / )"
                  onFocus={() => setPaletteOpen(true)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setPaletteOpen(true);
                  }}
                  aria-label="Abrir panel de búsqueda (Ctrl+K)"
                />
                {activeQuery ? (
                  <button
                    type="button"
                    class={styles.searchClear}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      dispatch("article-index | display");
                    }}
                    title="Limpiar búsqueda"
                    aria-label="Limpiar búsqueda"
                  >
                    ✕
                  </button>
                ) : (
                  <span class={styles.searchKbd} aria-hidden="true">
                    ⌘K
                  </span>
                )}
              </div>
            </div>

            {/* ───────── tag filter chips ───────── */}
            {tags.length > 0 && (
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
                  {activeTag && <span class={styles.filterBadge}>· {activeTag}</span>}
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
                    onClick={() => dispatch("unfilter | display")}
                  >
                    ✦ TODO · {corpus.length}
                  </button>
                  {tags.map((t) => (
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
            {osError && <p class={styles.note}>error: {osError}</p>}
            {empty && <p class={styles.note}>sin noticias todavía — mikoshi aún no ha publicado nada.</p>}
            {!loading && !osError && !empty && visible.length === 0 && (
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
                          <a
                            class={styles.title}
                            href={safeHref(link.url)}
                            target="_blank"
                            rel="noreferrer"
                            onClick={(e) => {
                              // Clic normal → pasa por la shell (links <url>); deja
                              // cmd/ctrl/shift/clic-medio al navegador (abrir/copiar).
                              if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                              e.preventDefault();
                              dispatch(`links "${link.url}"`);
                            }}
                          >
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
                              {truncateSummary(link.summary)}
                            </button>
                          )}
                          <div class={styles.metaRow}>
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

            {/* ───────── pager inferior ───────── */}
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
        links={corpus}
        cwd={cwd}
        onSelect={openDetail}
        onSearch={(q) => dispatch(`search "${q}" | display`)}
      />
    </>
  );

  // ───────── visor de texto genérico (cualquier fichero del VFS) ─────────
  // `display <fichero>` que no es feed ni ficha cae aquí: se vuelca el contenido
  // tal cual en el CRT, con la vuelta al archivo SIEMPRE disponible.
  function renderTextViewer() {
    return (
      <div class={styles.detail}>
        {!reduced && <div key={`t-${textView?.path ?? ""}`} class={styles.reloadFlash} aria-hidden="true" />}

        <div class={styles.detailBar}>
          <button type="button" class={styles.backBtn} onClick={closeDetail}>
            ◂ ARCHIVO
          </button>
          <span class={styles.textPath} title={textView?.path}>
            {textView?.path}
          </span>
          <span class={styles.detailKbd} aria-hidden="true">esc</span>
        </div>

        <div class={styles.textDoc}>
          <span class={styles.bracketTL} aria-hidden="true" />
          <span class={styles.bracketBR} aria-hidden="true" />
          <pre class={styles.textPre}>{textView ? textView.lines.join("\n") : ""}</pre>
        </div>
      </div>
    );
  }

  // ───────── visor de imágenes (easter egg ~/photos) ─────────
  // Panel tipo ficha: barra de vuelta + la foto en un GlitchImage con glitch
  // aleatorio cada vez. Los bytes llegan ofuscados (datagrama XML) y se decodifican
  // en memoria; si falla la descarga/decodificación → SIGNAL LOST.
  function renderImageViewer() {
    if (!imageView) return null;
    return (
      <div class={styles.detail}>
        {!reduced && <div key={`i-${imageView.path}`} class={styles.reloadFlash} aria-hidden="true" />}
        <div class={styles.detailBar}>
          <button type="button" class={styles.backBtn} onClick={closeDetail}>
            ◂ ARCHIVO
          </button>
          <span class={styles.textPath} title={imageView.path}>
            {imageView.path}
          </span>
          <span class={styles.detailKbd} aria-hidden="true">esc</span>
        </div>
        <div class={styles.imageWrap}>
          <ImageStage fragmentId={imageView.fragmentId} name={imageView.name} />
        </div>
      </div>
    );
  }

  // ───────── SIGNAL LOST — el "404" del visor del CRT ─────────
  function renderSignalLost() {
    return (
      <div class={styles.detail}>
        {!reduced && <div key={`s-${signalView?.path ?? ""}`} class={styles.reloadFlash} aria-hidden="true" />}
        <div class={styles.detailBar}>
          <button type="button" class={styles.backBtn} onClick={closeDetail}>
            ◂ ARCHIVO
          </button>
          <span class={styles.textPath} title={signalView?.path}>
            {signalView?.path}
          </span>
          <span class={styles.detailKbd} aria-hidden="true">esc</span>
        </div>
        <div class={styles.imageWrap}>
          <GlitchImage broken aspectRatio="4 / 3" caption={`// ${signalView ? basename(signalView.path) : "SEÑAL"} · SIN PORTADORA`} />
        </div>
      </div>
    );
  }

  // ───────── render de la FICHA dedicada (toda la metadata) ─────────
  function renderDetail() {
    return (
      <div class={styles.detail}>
        {!reduced && <div key={`d-${detail?.id ?? ""}`} class={styles.reloadFlash} aria-hidden="true" />}

        <div class={styles.detailBar}>
          <button type="button" class={styles.backBtn} onClick={closeDetail}>
            ◂ ARCHIVO
          </button>
          <span class={styles.detailKbd} aria-hidden="true">esc</span>
        </div>

        {!detail && !loading && (
          <p class={styles.note}>// FICHA NO ENCONTRADA — el enlace pudo borrarse del archivo.</p>
        )}

        {detail && (
          <article class={styles.dossier}>
            <span class={styles.bracketTL} aria-hidden="true" />
            <span class={styles.bracketBR} aria-hidden="true" />

            <header class={styles.dossierHead}>
              <div class={styles.dossierEyebrow}>
                <Favicon domain={detail.domain} class={styles.favicon} />
                <span class={styles.dossierDomain}>{detail.domain}</span>
                {selectedIndex >= 0 && (
                  <span class={styles.dossierIdx}>
                    · REG {String(selectedIndex + 1).padStart(3, "0")}/{corpus.length}
                  </span>
                )}
              </div>
              <h1 class={styles.dossierTitle}>
                {!reduced ? <GlitchText text={detail.title} trigger="interval" /> : detail.title}
              </h1>
              <a
                class={styles.openExt}
                href={safeHref(detail.url)}
                target="_blank"
                rel="noreferrer"
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                  e.preventDefault();
                  dispatch(`links "${detail.url}"`);
                }}
              >
                ABRIR ORIGINAL <span aria-hidden="true">↗</span>
              </a>
            </header>

            {detail.summary && (
              <section class={styles.dossierSection}>
                <h2 class={styles.dossierLabel}>RESUMEN</h2>
                <p class={styles.dossierSummary}>{detail.summary}</p>
              </section>
            )}

            <section class={styles.dossierSection}>
              <h2 class={styles.dossierLabel}>METADATA</h2>
              <dl class={styles.metaGrid}>
                <div class={styles.metaCell}>
                  <dt class={styles.metaCellKey}>URL</dt>
                  <dd class={styles.metaCellVal}>
                    <a
                      class={styles.urlVal}
                      href={safeHref(detail.url)}
                      target="_blank"
                      rel="noreferrer"
                      onClick={(e) => {
                        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                        e.preventDefault();
                        dispatch(`links "${detail.url}"`);
                      }}
                    >
                      {detail.url}
                    </a>
                  </dd>
                </div>
                <div class={styles.metaCell}>
                  <dt class={styles.metaCellKey}>DOMINIO</dt>
                  <dd class={styles.metaCellVal}>{detail.domain}</dd>
                </div>
                <div class={styles.metaCell}>
                  <dt class={styles.metaCellKey}>COMPARTIDO</dt>
                  <dd class={styles.metaCellVal}>
                    <time dateTime={detail.day}>
                      {detail.day} · {relTime(detail.day)}
                    </time>
                  </dd>
                </div>
                {detail.createdAt && (
                  <div class={styles.metaCell}>
                    <dt class={styles.metaCellKey}>ARCHIVADO</dt>
                    <dd class={styles.metaCellVal}>{fmtTs(detail.createdAt)}</dd>
                  </div>
                )}
                {detail.updatedAt && detail.updatedAt !== detail.createdAt && (
                  <div class={styles.metaCell}>
                    <dt class={styles.metaCellKey}>ACTUALIZADO</dt>
                    <dd class={styles.metaCellVal}>{fmtTs(detail.updatedAt)}</dd>
                  </div>
                )}
                {typeof detail.sortRank === "number" && (
                  <div class={styles.metaCell}>
                    <dt class={styles.metaCellKey}>ORDEN/DÍA</dt>
                    <dd class={styles.metaCellVal}>{detail.sortRank}</dd>
                  </div>
                )}
                <div class={styles.metaCell}>
                  <dt class={styles.metaCellKey}>ID</dt>
                  <dd class={`${styles.metaCellVal} ${styles.idVal}`}>{detail.id}</dd>
                </div>
              </dl>
            </section>

            {detail.tags.length > 0 && (
              <section class={styles.dossierSection}>
                <h2 class={styles.dossierLabel}>TAGS</h2>
                <div class={styles.tags}>
                  {detail.tags.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      class={styles.tag}
                      style={{ ["--tag-color" as string]: t.color }}
                      onClick={() => dispatch(`filter --tag "${t.label}" | display`)}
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
                onClick={() => copyPermalink(detail.id)}
                title="Copiar enlace permanente a esta ficha"
              >
                {copiedId === detail.id ? "✓ permalink copiado" : "# copiar permalink"}
              </button>
            </div>
          </article>
        )}
      </div>
    );
  }
}
