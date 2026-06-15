// ConsoleStatusBar — el raíl inferior de la consola: una pill de modo, una
// línea de prompt tipo terminal y un osciloscopio en vivo. Se enchufa en
// <ConsoleFrame footer={…}> o se usa suelto como tira de estado.
//
// Es pegamento presentacional: trae tu propio input como `children` (típicamente
// el campo de búsqueda), cablea tu propio estado. Honra prefers-reduced-motion
// (el caret idle deja de parpadear).
// Portado de ~/projects/mikoshi-design/src/components/console/ConsoleStatusBar.tsx
// (React → Preact).
import type { ComponentChildren } from "preact";
import { Oscilloscope, type Waveform } from "./Oscilloscope";
import styles from "./ConsoleStatusBar.module.css";

export type StatusPillTone = "accent" | "ok" | "warn" | "secondary" | "danger";

export interface ConsoleStatusBarProps {
  /** Pill de modo a la izquierda (`NETFEED`, `READY`…). Omitir para ninguna. */
  pill?: { label: string; tone?: StatusPillTone };
  /** Glifo de prompt antes del contenido de la línea (defecto `":"`). */
  prompt?: string;
  /**
   * El cuerpo de la línea REPL — un input, un eco de comando, lo que sea. Si
   * falta, se muestra un caret idle parpadeante.
   */
  children?: ComponentChildren;
  /** Meta alineada a la derecha tras el cuerpo (contadores, filtros…). */
  meta?: ComponentChildren;
  /** Pistas de teclado tenues, a la derecha (ocultas en anchos estrechos). */
  hints?: ComponentChildren;
  /**
   * Osciloscopio de cola. `true` para los valores por defecto, o un objeto para
   * elegir la traza. `ping` es un nonce: al cambiar, la traza pega un latigazo
   * (señal de "han entrado datos nuevos"). Pasar nada / `false` para omitirlo.
   */
  scope?: boolean | { wave?: Waveform; tone?: "accent" | "ok" | "danger" | "tertiary"; ping?: number };
  class?: string;
}

const PILL_CLASS: Record<StatusPillTone, string | undefined> = {
  accent: undefined,
  ok: styles.pillOk,
  warn: styles.pillWarn,
  secondary: styles.pillSecondary,
  danger: styles.pillDanger,
};

export function ConsoleStatusBar({
  pill,
  prompt = ":",
  children,
  meta,
  hints,
  scope,
  class: className,
}: ConsoleStatusBarProps) {
  const scopeCfg = scope === true ? {} : scope || null;
  return (
    <div class={[styles.status, className].filter(Boolean).join(" ")}>
      {pill && (
        <span class={[styles.pill, PILL_CLASS[pill.tone ?? "accent"]].filter(Boolean).join(" ")}>
          {pill.label}
        </span>
      )}

      <div class={styles.repl}>
        <span class={styles.prompt}>{prompt}</span>
        {children ?? <span class={styles.idleCaret} aria-hidden="true" />}
        {meta != null && <span class={styles.meta}>{meta}</span>}
      </div>

      {(hints != null || scopeCfg) && (
        <div class={styles.right}>
          {hints != null && <span class={styles.hints}>{hints}</span>}
          {scopeCfg && (
            <span class={styles.scope} aria-hidden="true">
              <Oscilloscope
                height={26}
                grid={false}
                tone={scopeCfg.tone ?? "ok"}
                wave={scopeCfg.wave ?? "pulse"}
                ping={scopeCfg.ping}
              />
            </span>
          )}
        </div>
      )}
    </div>
  );
}
