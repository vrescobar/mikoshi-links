// CRTSurface — superficie de monitor CRT: envuelve el contenido en scanlines,
// banda de refresco rodante, parpadeo de fósforo y viñeta. Portado de
// ~/projects/mikoshi-design/src/components/fx/CRTSurface.tsx (sin la animación
// de power on/off, que dependía del bleepEngine). Capas decorativas: nunca
// interceptan input. Honra prefers-reduced-motion (banda y flicker se paran).
import type { ComponentChildren } from "preact";
import { useReducedMotion } from "../../lib/useReducedMotion";
import "./CRTSurface.css";

export interface CRTSurfaceProps {
  children: ComponentChildren;
  /** Banda brillante que recorre el tubo cada pocos segundos (defecto on). */
  rolling?: boolean;
  /** Parpadeo de fósforo, un hum de brillo apenas perceptible (defecto on). */
  flicker?: boolean;
  /** Esquinas redondeadas + sombreado de barril (defecto on). */
  curvature?: boolean;
  class?: string;
}

export function CRTSurface({
  children,
  rolling = true,
  flicker = true,
  curvature = true,
  class: className,
}: CRTSurfaceProps) {
  const reduced = useReducedMotion();

  return (
    <div class={["crt", curvature ? "crt--curved" : "", className].filter(Boolean).join(" ")}>
      <div class={["crt__screen", !reduced && flicker ? "crt__screen--flicker" : ""].filter(Boolean).join(" ")}>
        {children}
      </div>
      {/* Capas FX — puramente decorativas. */}
      <div aria-hidden="true" class="crt__scanlines" />
      {!reduced && rolling ? <div aria-hidden="true" class="crt__band" /> : null}
      <div aria-hidden="true" class="crt__vignette" />
    </div>
  );
}
