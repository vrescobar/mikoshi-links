// BootSequence — log de arranque retro. Las líneas se teclean en ráfagas
// irregulares (1–5 chars por tick, con stalls ocasionales) bajo un cursor de
// bloque parpadeante; cada línea terminada recibe su sello [  OK  ] / [ FAIL ].
//
// Portado de ~/projects/mikoshi-design/src/components/fx/BootSequence.tsx
// (React → Preact). Sin audio (el original sonaba un bleep por ráfaga).
// Honra prefers-reduced-motion: el log completo se renderiza al instante.
import { useEffect, useRef, useState } from "preact/hooks";
import { useReducedMotion } from "../../lib/useReducedMotion";
import styles from "./BootSequence.module.css";

export type BootStatus = "ok" | "fail" | "warn" | "info" | "none";

export interface BootLine {
  text: string;
  /** Sello de estado al final de la línea cuando termina de teclearse. */
  status?: BootStatus;
  /** Pausa extra (ms) antes de empezar la línea — finge subsistemas lentos. */
  delay?: number;
}

export interface BootSequenceProps {
  lines: BootLine[];
  /** Media de caracteres por tick (~30ms). Mayor = ráfagas más rápidas. Def. 3. */
  speed?: number;
  /** Cabecera impresa al instante antes del log (p. ej. el banner de BIOS). */
  banner?: string;
  /** Se llama una vez tras aterrizar la última línea. */
  onDone?: () => void;
  class?: string;
}

const STATUS_TAG: Record<Exclude<BootStatus, "none">, string> = {
  ok: "[  OK  ]",
  fail: "[ FAIL ]",
  warn: "[ WARN ]",
  info: "[ .... ]",
};

export function BootSequence({ lines, speed = 3, banner, onDone, class: className }: BootSequenceProps) {
  const reduced = useReducedMotion();
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  // (lineIdx, chars tecleados de esa línea). lineIdx === lines.length → done.
  const [pos, setPos] = useState<{ line: number; chars: number }>(
    reduced ? { line: lines.length, chars: 0 } : { line: 0, chars: 0 },
  );

  useEffect(() => {
    if (reduced) {
      setPos({ line: lines.length, chars: 0 });
      onDoneRef.current?.();
      return;
    }

    setPos({ line: 0, chars: 0 });
    let line = 0;
    let chars = 0;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;

    const tick = () => {
      if (cancelled) return;
      const current = lines[line];
      if (!current) {
        onDoneRef.current?.();
        return;
      }

      if (chars === 0 && current.delay) {
        // Stall de subsistema antes de arrancar la línea.
        const stall = current.delay;
        const target = line;
        timer = setTimeout(() => {
          if (cancelled) return;
          chars = Math.min(1 + Math.floor(Math.random() * speed), current.text.length);
          setPos({ line: target, chars });
          timer = setTimeout(tick, 24 + Math.random() * 40);
        }, stall);
        return;
      }

      // Ráfaga de 1..(speed+2) chars; de vez en cuando un hipo (ráfaga de 0).
      const burst = Math.random() < 0.12 ? 0 : 1 + Math.floor(Math.random() * (speed + 2));
      chars = Math.min(chars + burst, current.text.length);
      setPos({ line, chars });

      if (chars >= current.text.length) {
        line += 1;
        chars = 0;
        // Beat entre líneas, más largo si la línea acaba de "fallar".
        const beat = current.status === "fail" ? 320 : 90;
        timer = setTimeout(tick, beat + Math.random() * 120);
      } else {
        timer = setTimeout(tick, 24 + Math.random() * 40);
      }
    };

    timer = setTimeout(tick, 280);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [lines, speed, reduced]);

  const done = pos.line >= lines.length;

  return (
    <div class={[styles.boot, className].filter(Boolean).join(" ")} role="log" aria-live="polite">
      {banner ? <pre class={styles.banner}>{banner}</pre> : null}
      <ol class={styles.lines}>
        {lines.map((l, i) => {
          if (i > pos.line) return null;
          const typing = i === pos.line;
          const text = typing ? l.text.slice(0, pos.chars) : l.text;
          const status = !typing && l.status && l.status !== "none" ? l.status : null;
          return (
            <li key={i} class={styles.line}>
              <span class={styles.prompt}>&gt;</span>
              <span class={styles.text}>{text}</span>
              {typing ? (
                <span aria-hidden="true" class={styles.cursor}>
                  █
                </span>
              ) : null}
              {status ? <span class={`${styles.tag} ${styles[status]}`}>{STATUS_TAG[status]}</span> : null}
            </li>
          );
        })}
        {done ? (
          <li class={styles.line}>
            <span class={styles.prompt}>&gt;</span>
            <span aria-hidden="true" class={`${styles.cursor} ${styles.idle}`}>
              █
            </span>
          </li>
        ) : null}
      </ol>
    </div>
  );
}
