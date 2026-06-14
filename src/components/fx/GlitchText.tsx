// GlitchText — texto con corrupción RGB-split. Dos capas fantasma cromáticas
// (accent + tertiary) bajo el texto real, cizalladas por clip-path animado, como
// un vídeo corrupto. Las capas son clones aria-hidden: el lector de pantalla
// sólo ve el texto limpio. Honra prefers-reduced-motion (texto plano estático).
// Portado de ~/projects/mikoshi-design/src/components/fx/GlitchText.tsx.
import type { JSX } from "preact";
import { useReducedMotion } from "../../lib/useReducedMotion";
import "./GlitchText.css";

export type GlitchTrigger = "hover" | "always" | "interval";

export interface GlitchTextProps {
  text: string;
  /** hover (defecto, seguro) · always (continuo) · interval (ráfagas). */
  trigger?: GlitchTrigger;
  as?: keyof JSX.IntrinsicElements;
  class?: string;
}

export function GlitchText({ text, trigger = "hover", as: Tag = "span", class: className }: GlitchTextProps) {
  const reduced = useReducedMotion();

  if (reduced) {
    return <Tag class={["glitch", className].filter(Boolean).join(" ")}>{text}</Tag>;
  }

  const triggerClass =
    trigger === "always" ? "glitch--always" : trigger === "interval" ? "glitch--interval" : "glitch--hover";

  return (
    <Tag class={["glitch", triggerClass, className].filter(Boolean).join(" ")} data-text={text}>
      <span aria-hidden="true" class="glitch__layer glitch__layer--a">
        {text}
      </span>
      <span aria-hidden="true" class="glitch__layer glitch__layer--b">
        {text}
      </span>
      <span class="glitch__base">{text}</span>
    </Tag>
  );
}
