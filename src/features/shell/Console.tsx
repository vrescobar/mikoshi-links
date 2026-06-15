// Console.tsx — la consola TTY inline del footer (E3).
//
// El raíl inferior del CRT deja de ser decorativo: es la shell. Arriba, el
// viewport (feed/ficha); aquí abajo, el scrollback de salida + el prompt vivo.
// Escribir + Enter ejecuta por el kernel (dispatch); la salida textual aparece
// debajo. El osciloscopio se conserva como acento. Honra reduced-motion (CSS).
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
}: ConsoleProps) {
  const prompt = promptLabel(cwd);
  const [input, setInput] = useState("");
  const [history, setHistory] = useState<string[]>([]);
  const [histIdx, setHistIdx] = useState(-1);
  const [open, setOpen] = useState(true);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Auto-scroll al fondo cuando entran líneas nuevas.
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines, open]);

  const submit = useCallback(() => {
    const raw = input;
    setInput("");
    setHistIdx(-1);
    if (raw.trim()) setHistory((h) => [...h, raw]);
    dispatch(raw);
    setOpen(true);
  }, [input, dispatch]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      submit();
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
    // Esc lo deja escapar: NetFeed lo gestiona (blur).
  };

  return (
    <div class={styles.console}>
      {open && lines.length > 0 && (
        <div class={styles.scroll} ref={scrollRef} role="log" aria-live="polite" aria-label="salida de la consola">
          {lines.map((l, i) => (
            <div key={i} class={`${styles.line} ${lineClass(l.kind)}`}>
              {l.kind === "in" ? <span class={styles.linePrompt}>{l.prompt ?? prompt} </span> : null}
              {l.text}
            </div>
          ))}
        </div>
      )}

      <div class={styles.bar}>
        <button
          type="button"
          class={styles.pill}
          onClick={() => setOpen((o) => !o)}
          title={open ? "Plegar salida" : "Desplegar salida"}
          aria-expanded={open}
        >
          {pill}
        </button>

        <div class={styles.repl}>
          <span class={styles.prompt} aria-hidden="true">
            {prompt}
          </span>
          <input
            ref={inputRef}
            type="text"
            class={styles.input}
            value={input}
            onInput={(e) => setInput((e.target as HTMLInputElement).value)}
            onKeyDown={onKeyDown}
            spellcheck={false}
            autocomplete="off"
            autocorrect="off"
            autocapitalize="off"
            aria-label="Línea de órdenes — escribe 'help'"
            placeholder="help · article-index | filter --tag … | display"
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
