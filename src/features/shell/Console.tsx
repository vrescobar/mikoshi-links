// Console.tsx — la consola TTY inline del footer (estilo "Quake").
//
// Plegada por defecto: sólo el prompt vivo + un "peek" con el ÚLTIMO comando
// ejecutado (1 línea, sin crecer). Así, navegando la web a clicks, no roba
// pantalla. Al ENFOCAR la shell (click/teclado) se despliega y muestra el
// scrollback completo (histórico + salidas); al desenfocar, se repliega. Honra
// reduced-motion (sin la animación de deslizado).
import type { RefObject } from "preact";
import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import { Oscilloscope, type Waveform } from "../../components/fx/Oscilloscope";
import type { ConsoleLine } from "./types";
import { promptLabel } from "./osRuntime";
import styles from "./Console.module.css";

function lineClass(kind: ConsoleLine["kind"]): string {
  switch (kind) {
    case "in":
      return styles.in ?? "";
    case "err":
      return styles.err ?? "";
    case "sys":
      return styles.sys ?? "";
    default:
      return "";
  }
}

export interface ConsoleProps {
  lines: ConsoleLine[];
  dispatch(input: string): void;
  clearConsole(): void;
  scopeWave: Waveform;
  scopePing: number;
  /** Directorio de trabajo actual (para el prompt vivo). */
  cwd: string;
  /** Texto de modo a la izquierda del prompt (p. ej. "NETFEED · pág 1/9"). */
  pill: string;
  /** Pistas de teclado tenues a la derecha. */
  hints?: string;
  /** Ref al input para enfocarlo desde fuera (tecla ` o /). */
  inputRef?: RefObject<HTMLInputElement>;
  /** Prompt vivo del desafío de contraseña (`sudo`/`su`): enmascara la entrada. */
  authPrompt?: string | null;
  /** Entrega el intento de contraseña (siempre falla). */
  submitAuth?(value: string): void;
  /** Autocompletado TAB: del input actual devuelve el nuevo (igual si no avanza). */
  complete?(input: string): string;
}

export function Console({
  lines,
  dispatch,
  clearConsole,
  scopeWave,
  scopePing,
  cwd,
  pill,
  hints,
  inputRef,
  authPrompt,
  submitAuth,
  complete,
}: ConsoleProps) {
  // En modo password (sudo/su) el prompt vivo es el del desafío y la entrada se
  // enmascara; al ENTER se entrega al validador (no a la shell) y siempre falla.
  const authMode = Boolean(authPrompt);
  const prompt = authPrompt ?? promptLabel(cwd);
  const [input, setInput] = useState("");
  const [history, setHistory] = useState<string[]>([]);
  const [histIdx, setHistIdx] = useState(-1);
  // Desplegada = la shell tiene el foco (estilo Quake). Navegar la web (clicks
  // fuera) la mantiene plegada.
  const [expanded, setExpanded] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const localRef = useRef<HTMLInputElement>(null);
  const ref = inputRef ?? localRef;

  // Auto-scroll al fondo cuando entran líneas nuevas (estando desplegada).
  useEffect(() => {
    if (!expanded) return;
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines, expanded]);

  // Se pliega SÓLO al hacer click FUERA de la caja (no al hacer click dentro
  // para, p. ej., seleccionar texto). Estilo Quake con foco "pegajoso".
  useEffect(() => {
    if (!expanded) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setExpanded(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [expanded]);

  // Despliega la shell y enfoca el input. En móvil plegado el input está oculto
  // (sólo se ve el asa ❯): por eso enfocamos en el frame siguiente, ya visible.
  const expand = useCallback(() => {
    setExpanded(true);
    requestAnimationFrame(() => ref.current?.focus());
  }, [ref]);

  const submit = useCallback(() => {
    const raw = input;
    setInput("");
    setHistIdx(-1);
    if (authMode) {
      // No guardar la contraseña en el historial ni hacerle eco: entregar y fallar.
      submitAuth?.(raw);
      return;
    }
    if (raw.trim()) setHistory((h) => [...h, raw]);
    dispatch(raw);
  }, [input, dispatch, authMode, submitAuth]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      submit();
    } else if (e.key === "Tab") {
      // Autocompletar (estilo bash). En modo password no completa (ni pierde foco).
      e.preventDefault();
      if (authMode || !complete) return;
      const next = complete(input);
      if (next !== input) {
        setInput(next);
        setHistIdx(-1);
      }
    } else if (authMode) {
      // Durante el desafío de contraseña no hay navegación por historial.
      return;
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!history.length) return;
      const idx = histIdx < 0 ? history.length - 1 : Math.max(0, histIdx - 1);
      setHistIdx(idx);
      setInput(history[idx] ?? "");
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (histIdx < 0) return;
      const idx = histIdx + 1;
      if (idx >= history.length) {
        setHistIdx(-1);
        setInput("");
      } else {
        setHistIdx(idx);
        setInput(history[idx] ?? "");
      }
    } else if (e.key === "l" && e.ctrlKey) {
      e.preventDefault();
      clearConsole();
    }
  };

  // El último comando tecleado. Plegada, la barra muestra SÓLO ese último comando
  // (como placeholder, sin nada del histórico); desplegada, la barra va en blanco
  // con su ayuda y el histórico aparece arriba.
  let lastCmd: ConsoleLine | undefined;
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    if (lines[i]?.kind === "in") {
      lastCmd = lines[i];
      break;
    }
  }
  const helpText = "help · ⇥ autocompleta · article-index | filter --tag … | display";
  // Texto que "asoma" en la barra plegada: el último comando (o la ayuda si aún
  // no se ha tecleado nada). Sólo cuando NO está desplegada ni en modo password.
  const peekText = !expanded && !authMode ? (lastCmd?.text ?? null) : null;

  return (
    <div ref={rootRef} class={`${styles.console} ${expanded ? styles.expanded : styles.collapsed}`}>
      {/* scrollback (desplegado): histórico + salidas */}
      <div class={styles.scroll} ref={scrollRef} role="log" aria-live="polite" aria-label="salida de la consola">
        {lines.map((l, i) => (
          <div key={i} class={`${styles.line} ${lineClass(l.kind)}`}>
            {l.kind === "in" ? <span class={styles.linePrompt}>{l.prompt ?? prompt} </span> : null}
            {l.text}
          </div>
        ))}
      </div>

      <div class={styles.bar} onMouseDown={() => (expanded ? ref.current?.focus() : expand())}>
        <button
          type="button"
          class={styles.pill}
          onMouseDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (expanded) {
              setExpanded(false);
              ref.current?.blur();
            } else {
              expand();
            }
          }}
          title={expanded ? "Plegar la shell" : "Desplegar la shell"}
          aria-expanded={expanded}
        >
          {/* En móvil plegado, el texto se oculta y el CSS pinta el asa ❯. */}
          <span class={styles.pillLabel}>{pill}</span>
        </button>

        <div class={styles.repl}>
          <span class={styles.prompt} aria-hidden="true">
            {prompt}
          </span>
          <input
            ref={ref}
            type={authMode ? "password" : "text"}
            class={`${styles.input} ${peekText ? styles.peeking : ""}`}
            value={input}
            onInput={(e) => setInput((e.target as HTMLInputElement).value)}
            onKeyDown={onKeyDown}
            onFocus={() => setExpanded(true)}
            spellcheck={false}
            autocomplete="off"
            autocorrect="off"
            autocapitalize="off"
            aria-label={authMode ? "Contraseña" : "Línea de órdenes — escribe 'help'"}
            placeholder={authMode ? "" : (peekText ?? helpText)}
          />
        </div>

        <div class={styles.right}>
          {hints && <span class={styles.hints}>{hints}</span>}
          <span class={styles.scope} aria-hidden="true">
            <Oscilloscope height={26} grid={false} tone="accent" wave={scopeWave} ping={scopePing} />
          </span>
        </div>
      </div>
    </div>
  );
}
