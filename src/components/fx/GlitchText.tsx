// GlitchText — corrupción RGB-split sobre el texto. Portado (simplificado) de
// ~/projects/mikoshi-design/src/components/fx/GlitchText.tsx.
//
// STUB: aplica las pseudo-capas roja/cian vía CSS (data-text). El disparo por
// hover/intervalo se afina en implementación.
import "./GlitchText.css";

export function GlitchText({ text }: { text: string }) {
  return (
    <span class="glitch" data-text={text}>
      {text}
    </span>
  );
}
