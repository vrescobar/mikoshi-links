// CommandPalette — buscador FUZZY tipo terminal (overlay) abierto con Ctrl/Cmd+K.
// Busca sobre TODA la base de datos (todos los días, no sólo el visible): teclea,
// navega con ↑/↓, INTRO abre el enlace en una pestaña nueva, ESC aborta. Piel
// "salmorejo:~$" con caret de bloque; resultados como líneas de shell con el día.
//
// Adaptado de ~/projects/mikoshi-design/src/components/feedback/CommandPalette.tsx
// (React → Preact): aquí las entradas son enlaces y el ranking es Fuse.js (el
// mismo motor que el filtro del día), pero sobre el corpus completo.
import { useEffect, useMemo, useState } from "preact/hooks";
import type { LinkItem } from "../../lib/api";
import { makeFuse, fuzzySearch } from "../../lib/fuzzy";
import { Overlay } from "./Overlay";
import styles from "./CommandPalette.module.css";

const MAX_RESULTS = 20;

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  /** Corpus donde buscar: TODOS los enlaces de la BD (no sólo el día visible). */
  links: LinkItem[];
  /** Abre la FICHA dedicada del enlace elegido (no la web externa): el usuario
   *  llega a toda la metadata desde la búsqueda. */
  onSelect: (id: string) => void;
}

export function CommandPalette({ open, onClose, links, onSelect }: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActive(0);
    }
  }, [open]);

  const fuse = useMemo(() => makeFuse(links), [links]);
  const results = useMemo(() => fuzzySearch(fuse, query).slice(0, MAX_RESULTS), [fuse, query]);

  function go(link: LinkItem) {
    onClose();
    onSelect(link.id);
  }

  function handleKey(e: KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const target = results[active];
      if (target) go(target);
    }
  }

  return (
    <Overlay title="salmorejo shell" open={open} onClose={onClose}>
      <div class={styles.shellRow}>
        <span class={styles.shellPrompt} aria-hidden="true">
          salmorejo:~$
        </span>
        <input
          type="text"
          class={styles.shellInput}
          placeholder="buscar en todo el archivo…"
          value={query}
          onInput={(e) => {
            setQuery((e.target as HTMLInputElement).value);
            setActive(0);
          }}
          onKeyDown={handleKey}
          autoFocus
          aria-label="Buscar despacho"
          aria-controls="palette-list"
          aria-activedescendant={results[active] ? `palette-opt-${active}` : undefined}
        />
      </div>
      <ul id="palette-list" role="listbox" class={styles.shellList}>
        {results.length === 0 && (
          <li class={styles.empty}>{`salmorejo: sin señal: ${query || "—"}`}</li>
        )}
        {results.map((link, i) => (
          <li
            id={`palette-opt-${i}`}
            key={link.id}
            role="option"
            aria-selected={i === active}
            class={`${styles.shellOption} ${i === active ? styles.active : ""}`}
            onMouseEnter={() => setActive(i)}
            onMouseDown={(e) => {
              e.preventDefault();
              go(link);
            }}
          >
            <span class={styles.shellCmd}>{link.title}</span>
            <span class={styles.shellComment}>
              # {link.domain} · {link.day}
            </span>
          </li>
        ))}
      </ul>
      <p class={styles.shellHint} aria-hidden="true">
        {"# ↑/↓ navega · INTRO abre la ficha · ESC aborta"}
      </p>
    </Overlay>
  );
}
