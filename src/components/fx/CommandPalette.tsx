// CommandPalette — el buscador FUZZY como comando de la shell (overlay, Ctrl/Cmd+K
// o `/`). La piel es una línea de shell: `:~$ search <query>`. Teclea para
// previsualizar resultados (Fuse.js sobre TODO el corpus). Al teclear NO hay nada
// preseleccionado: INTRO vuelca la búsqueda al feed (`search "<query>" | display`).
// ↑/↓ (o hover) selecciona un resultado; entonces INTRO lo abre — `open <id>`, su
// ficha (igual que un click). ⇧/Ctrl/Cmd+INTRO fuerza siempre el volcado al feed.
// ESC aborta.
//
// Adaptado de ~/projects/mikoshi-design/src/components/feedback/CommandPalette.tsx
// (React → Preact): entradas = enlaces, ranking = Fuse.js (mismo motor del filtro).
import { useEffect, useMemo, useState } from "preact/hooks";
import type { LinkItem } from "../../lib/api";
import { makeFuse, fuzzySearch } from "../../lib/fuzzy";
import { promptLabel } from "../../features/shell/osRuntime";
import { Overlay } from "./Overlay";
import styles from "./CommandPalette.module.css";

const MAX_RESULTS = 20;

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  /** Corpus donde buscar: TODOS los enlaces de la BD (no sólo el día visible). */
  links: LinkItem[];
  /** cwd actual (para pintar el prompt de la shell). */
  cwd: string;
  /** Click en un resultado → `open <id>` (su ficha). */
  onSelect: (id: string) => void;
  /** INTRO → `search "<query>" | display` (resultados al feed). */
  onSearch: (query: string) => void;
}

export function CommandPalette({ open, onClose, links, cwd, onSelect, onSearch }: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  // -1 = NADA preseleccionado. Sólo ↑/↓ (o hover) seleccionan un resultado; así,
  // teclear y pulsar INTRO ejecuta la búsqueda al feed en vez de abrir el primero.
  const [active, setActive] = useState(-1);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActive(-1);
    }
  }, [open]);

  const fuse = useMemo(() => makeFuse(links), [links]);
  const results = useMemo(() => fuzzySearch(fuse, query).slice(0, MAX_RESULTS), [fuse, query]);

  function go(link: LinkItem) {
    onClose();
    onSelect(link.id);
  }

  function runSearch() {
    const q = query.trim();
    onClose();
    if (q) onSearch(q);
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
      // INTRO abre el resultado resaltado (igual que un click). Sólo si NO hay
      // resultados cae a ejecutar la búsqueda cruda. Con modificador (shift/ctrl/
      // cmd) se fuerza «volcar la búsqueda al feed» (search …|display).
      const sel = results[active];
      if ((e.shiftKey || e.ctrlKey || e.metaKey) || !sel) runSearch();
      else go(sel);
    }
  }

  return (
    <Overlay title="search" open={open} onClose={onClose}>
      <div class={styles.shellRow}>
        <span class={styles.shellPrompt} aria-hidden="true">
          {promptLabel(cwd)} search
        </span>
        <input
          type="text"
          class={styles.shellInput}
          placeholder="<texto> — INTRO ejecuta search …|display"
          value={query}
          onInput={(e) => {
            setQuery((e.target as HTMLInputElement).value);
            setActive(-1);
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
          <li class={styles.empty}>{`sin señal: ${query || "—"}`}</li>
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
        {"# ↑↓ mueve · INTRO → abre · ⇧INTRO → al feed · ESC aborta"}
      </p>
    </Overlay>
  );
}
