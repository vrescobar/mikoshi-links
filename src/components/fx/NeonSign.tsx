// NeonSign — rótulo de neón con parpadeo de encendido. Portado (simplificado)
// de ~/projects/mikoshi-design/src/components/fx/NeonSign.tsx.
//
// STUB: render + glow básico. El parpadeo "inestable" y las "letras fundidas"
// (brokenLetters) se completan en implementación.
import type { JSX } from "preact";
import "./NeonSign.css";

type Tone = "accent" | "secondary" | "tertiary" | "danger";

export function NeonSign({
  text,
  tone = "accent",
  as: Tag = "span",
}: {
  text: string;
  tone?: Tone;
  as?: keyof JSX.IntrinsicElements;
}) {
  return <Tag class={`neon neon--${tone}`} data-text={text}>{text}</Tag>;
}
