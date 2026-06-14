// NetFeed — la portada: una PÁGINA POR DÍA de noticias, con búsqueda difusa y
// tags coloreados. Adaptado del surface NetFeed de ~/projects/mikoshi-design
// (React → Preact), SIN columnas de puntos (PTS), comentarios (⌗) ni hilos:
// aquí no hay usuarios. Se conserva el lenguaje visual (CRT, neón, glitch
// aleatorio por fila, interferencia, cascade, brackets HUD).
import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { api, type LinkItem, type Tag } from "../../lib/api";
import { fuzzySearch, makeFuse } from "../../lib/fuzzy";
import { useReducedMotion } from "../../lib/useReducedMotion";
import { useKeyboardShortcut } from "../../lib/useKeyboardShortcut";
import { ConsoleFrame } from "../../components/fx/ConsoleFrame";
import { ConsoleStatusBar } from "../../components/fx/ConsoleStatusBar";
import { CommandPalette } from "../../components/fx/CommandPalette";
import { NeonSign, type NeonFlicker } from "../../components/fx/NeonSign";
import { GlitchText, type GlitchTrigger } from "../../components/fx/GlitchText";
import styles from "./NetFeed.module.css";

const BRAND = "Netfeed del Salmorejo Perfecto";

/** Corrupción por-fila (por día): unos pocos enlaces con glitch RGB, otros con
 *  un barrido de "interferencia". Aleatorio en cada carga, pero todo es
 *  animación que colapsa bajo prefers-reduced-motion. */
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

/** Paleta de tags presentes en el día (únicos por label, conservan su color). */
function dayTags(links: LinkItem[]): Tag[] {
  const seen = new Map<string, Tag>();
  for (const l of links) for (const t of l.tags) if (!seen.has(t.label)) seen.set(t.label, t);
  return [...seen.values()].sort((a, b) => a.label.localeCompare(b.label));
}

export function NetFeed() {
  const reduced = useReducedMotion();
  const [days, setDays] = useState<string[]>([]);
  const [daysLoaded, setDaysLoaded] = useState(false);
  const [dayIndex, setDayIndex] = useState(0);
  const [links, setLinks] = useState<LinkItem[]>([]);
  const [query, setQuery] = useState("");
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  // Corpus completo para la búsqueda fuzzy GLOBAL (palette Ctrl+K): toda la BD,
  // no sólo el día visible. Se carga perezosamente la primera vez que se abre.
  const [allLinks, setAllLinks] = useState<LinkItem[] | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const day = days[dayIndex] ?? null;

  // Ctrl/Cmd+K abre el buscador tipo terminal (overlay), también mientras se
  // teclea en el campo del día (skipWhenTyping: false).
  const openPalette = useCallback((e?: KeyboardEvent) => {
    e?.preventDefault();
    setPaletteOpen(true);
  }, []);
  useKeyboardShortcut("mod+k", openPalette, { skipWhenTyping: false });

  // Carga (una vez) el corpus completo cuando se abre la palette por primera vez.
  useEffect(() => {
    if (!paletteOpen || allLinks) return;
    let alive = true;
    api
      .allLinks()
      .then((r) => alive && setAllLinks(r.links))
      .catch(() => {
        /* si falla, la palette cae al set del día (abajo) */
      });
    return () => {
      alive = false;
    };
  }, [paletteOpen, allLinks]);

  // 1) Lista de días (eje de la paginación), una vez.
  useEffect(() => {
    let alive = true;
    api
      .days()
      .then((r) => alive && setDays(r.days))
      .catch((e: unknown) => alive && setError(String(e)))
      .finally(() => alive && setDaysLoaded(true));
    return () => {
      alive = false;
    };
  }, []);

  // 2) Noticias del día seleccionado. Resetea filtros transitorios al cambiar.
  useEffect(() => {
    if (!day) {
      setLinks([]);
      if (daysLoaded) setLoading(false);
      return;
    }
    let alive = true;
    setLoading(true);
    setActiveTag(null);
    setQuery("");
    api
      .links(day)
      .then((feed) => {
        if (!alive) return;
        setLinks(feed.links ?? []);
        setError(null);
      })
      .catch((e: unknown) => alive && setError(String(e)))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [day, daysLoaded]);

  const neon = useMemo(() => rollNeon(BRAND), []);
  const rowFx = useMemo(() => rollRowFx(links), [links]);
  const tags = useMemo(() => dayTags(links), [links]);

  const fuse = useMemo(() => makeFuse(links), [links]);
  const searched = useMemo(() => fuzzySearch(fuse, query), [fuse, query]);
  const visible = useMemo(
    () => (activeTag ? searched.filter((l) => l.tags.some((t) => t.label === activeTag)) : searched),
    [searched, activeTag],
  );

  // Navegación de días: días ordenados DESC ⇒ índice mayor = más antiguo.
  const canOlder = dayIndex < days.length - 1;
  const canNewer = dayIndex > 0;
  const goDay = (next: number) => {
    if (next < 0 || next >= days.length) return;
    setDayIndex(next);
  };

  const toggleTag = (label: string) => setActiveTag((cur) => (cur === label ? null : label));

  // Atajos globales (ignorados al escribir): ◂/▸ días, "/" busca, Esc limpia.
  const live = useRef({ dayIndex, canOlder, canNewer });
  live.current = { dayIndex, canOlder, canNewer };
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
          if (s.canOlder) {
            e.preventDefault();
            goDay(s.dayIndex + 1);
          }
          break;
        case "ArrowRight":
        case "l":
          if (s.canNewer) {
            e.preventDefault();
            goDay(s.dayIndex - 1);
          }
          break;
        case "/":
          e.preventDefault();
          searchRef.current?.focus();
          break;
        case "Escape":
          setQuery("");
          setActiveTag(null);
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // Vinculado una vez: los handlers leen estado fresco vía live.current.
  }, []);

  const empty = daysLoaded && days.length === 0;

  const statusMeta = `${day ?? "—"} · ${visible.length} SEÑALES${query || activeTag ? " · FILTRADO" : ""}`;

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
      brandSub={`DAILY DROP · ${day ?? "—"}`}
      meta={[
        { key: "drop", value: days.length > 0 ? `${dayIndex + 1}/${days.length}` : "0/0" },
        { key: "señales", value: visible.length, optional: true },
      ]}
      command={{ label: "⌘K BUSCAR", onTrigger: () => setPaletteOpen(true), ariaLabel: "Abrir búsqueda (Ctrl+K)" }}
      footer={
        <ConsoleStatusBar
          pill={{ label: "NETFEED" }}
          prompt="$"
          meta={statusMeta}
          hints="⌘K busca · ◂ ▸ días · esc limpia"
          scope={{ wave: "composite", tone: "accent" }}
        />
      }
    >
      <div class={styles.feedBody}>
        {/* ───────── day nav + search ───────── */}
        <div class={styles.controls}>
          <div class={styles.dayNav}>
            <button
              type="button"
              class={styles.dayBtn}
              onClick={() => goDay(dayIndex + 1)}
              disabled={!canOlder}
              aria-label="Día anterior"
            >
              ◂
            </button>
            <span class={styles.dayLabel}>
              <span class={styles.dayDate}>{day ?? "—"}</span>
              <span class={styles.dayIndex}>
                {days.length > 0 ? `${dayIndex + 1}/${days.length}` : "0/0"}
              </span>
            </span>
            <button
              type="button"
              class={styles.dayBtn}
              onClick={() => goDay(dayIndex - 1)}
              disabled={!canNewer}
              aria-label="Día siguiente"
            >
              ▸
            </button>
          </div>

          <div class={styles.searchWrap}>
            <span class={styles.searchPrompt} aria-hidden="true">
              ⌕
            </span>
            <input
              ref={searchRef}
              class={styles.search}
              type="search"
              placeholder="buscar en este drop…  ( / )"
              value={query}
              onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
              aria-label="Búsqueda difusa"
            />
          </div>
        </div>

        {/* ───────── tag filter chips ───────── */}
        {tags.length > 0 && (
          <div class={styles.tagGroup} role="group" aria-label="Filtrar por tag">
            <button
              type="button"
              class={`${styles.tagChip} ${activeTag === null ? styles.tagOn : ""}`}
              onClick={() => setActiveTag(null)}
            >
              ✦ TODO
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
                    <span class={styles.rank}>{String(i + 1).padStart(2, "0")}</span>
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
                  </li>
                ))}
              </ol>
            </div>
          </div>
        )}
      </div>
    </ConsoleFrame>
    <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} links={allLinks ?? links} />
    </>
  );
}
