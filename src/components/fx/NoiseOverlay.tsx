// NoiseOverlay — grano de película animado vía feTurbulence (SVG). La semilla de
// turbulencia salta de forma discreta varias veces por segundo, así el grano
// repta como estática analógica. Pura decoración: aria-hidden, pointer-events
// none. Honra prefers-reduced-motion (el grano se congela).
// Portado de ~/projects/mikoshi-design/src/components/fx/NoiseOverlay.tsx.
import { useId } from "preact/hooks";
import { useReducedMotion } from "../../lib/useReducedMotion";
import "./NoiseOverlay.css";

export interface NoiseOverlayProps {
  /** Fuerza del grano, 0..1 (defecto 0.05 — atmósfera, no nieve). */
  opacity?: number;
  /** Mezcla contra el contenido de abajo (defecto "soft-light"). */
  blend?: "soft-light" | "screen" | "overlay";
}

export function NoiseOverlay({ opacity = 0.05, blend = "soft-light" }: NoiseOverlayProps) {
  const reduced = useReducedMotion();
  const filterId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const blendClass = blend === "soft-light" ? "noise--soft-light" : `noise--${blend}`;

  return (
    <svg aria-hidden="true" class={["noise", blendClass].join(" ")} style={{ opacity }}>
      <filter id={filterId}>
        <feTurbulence type="fractalNoise" baseFrequency="0.82" numOctaves="2" seed="7" stitchTiles="stitch">
          {!reduced ? (
            <animate
              attributeName="seed"
              values="7;13;29;47;63;81;7"
              dur="0.6s"
              repeatCount="indefinite"
              calcMode="discrete"
            />
          ) : null}
        </feTurbulence>
        <feColorMatrix type="saturate" values="0" />
      </filter>
      <rect width="100%" height="100%" filter={`url(#${filterId})`} />
    </svg>
  );
}
