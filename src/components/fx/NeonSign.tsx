// NeonSign — rótulo de neón con parpadeo de encendido y letras "fundidas".
// Portado de ~/projects/mikoshi-design/src/components/fx/NeonSign.tsx (React →
// Preact). El texto se parte en spans por-letra para que tubos individuales
// fallen. Honra prefers-reduced-motion: el glow se queda, el parpadeo se para.
import type { JSX } from "preact";
import { useReducedMotion } from "../../lib/useReducedMotion";
import "./NeonSign.css";

export type NeonTone = "accent" | "secondary" | "tertiary" | "danger" | "warn";
export type NeonFlicker = "off" | "subtle" | "unstable";

export interface NeonSignProps {
  text: string;
  tone?: NeonTone;
  flicker?: NeonFlicker;
  /** Índices (0-based) de letras con el tubo roto: zumban con timing irregular. */
  brokenLetters?: number[];
  as?: keyof JSX.IntrinsicElements;
  class?: string;
}

export function NeonSign({
  text,
  tone = "accent",
  flicker = "subtle",
  brokenLetters = [],
  as: Tag = "h2",
  class: className,
}: NeonSignProps) {
  const reduced = useReducedMotion();
  const broken = new Set(brokenLetters);
  const flickerClass =
    !reduced && flicker !== "off"
      ? flicker === "unstable"
        ? "neon--unstable"
        : "neon--subtle"
      : "";

  return (
    <Tag
      class={["neon", `neon--${tone}`, flickerClass, className].filter(Boolean).join(" ")}
      aria-label={text}
    >
      {text.split("").map((ch, i) => (
        <span
          key={i}
          aria-hidden="true"
          class={[
            "neon__letter",
            !reduced && broken.has(i) ? "neon__letter--broken" : "",
            // Desfasa los dos ritmos de zumbido para que tubos vecinos no
            // parpadeen sincronizados.
            !reduced && broken.has(i) && i % 2 === 1 ? "neon__letter--alt" : "",
          ]
            .filter(Boolean)
            .join(" ")}
        >
          {ch === " " ? " " : ch}
        </span>
      ))}
    </Tag>
  );
}
