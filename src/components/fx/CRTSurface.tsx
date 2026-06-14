// CRTSurface — envoltorio de pantalla con scanlines + viñeta + banda de
// refresco rodante + aberración cromática. Portado (simplificado) de
// ~/projects/mikoshi-design/src/components/fx (React → Preact).
//
// STUB: estructura y capas listas; el refinamiento de las animaciones (roll,
// flicker) se completa en la fase de implementación. Respeta prefers-reduced-motion
// vía los tokens cine zeroados en theme.tokens.css.
import type { ComponentChildren } from "preact";
import "./CRTSurface.css";

export function CRTSurface({ children }: { children: ComponentChildren }) {
  return (
    <div class="crt">
      {children}
      <div class="crt__scan" aria-hidden="true" />
    </div>
  );
}
