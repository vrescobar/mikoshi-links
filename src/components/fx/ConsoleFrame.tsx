// ConsoleFrame — el chrome reutilizable del NetFeed: un tubo CRT de fósforo con
// una cabecera de marca, un slot de cuerpo que aloja una aplicación entera, y
// una línea de estado / REPL inferior opcional. Posee sólo el chasis (bisel,
// scanlines, cabecera, raíl de footer); la app embebida trae su propio layout.
//
// Atmósfera: bisel de tubo curvado, scanlines CRT + banda de refresco rodante +
// glare de cristal, marca de neón. Todo resuelve desde tokens --mks-*, así
// re-tinta por tema; el movimiento CRT honra prefers-reduced-motion (las
// scanlines estáticas quedan, la animación se cae).
// Portado de ~/projects/mikoshi-design/src/components/console/ConsoleFrame.tsx
// (React → Preact). Sin el <NoiseOverlay> interno del original: el grano global
// lo pinta App.
import type { ComponentChildren } from "preact";
import { NeonSign } from "./NeonSign";
import styles from "./ConsoleFrame.module.css";

/** Un readout en la cabecera del marco (`node 7B`, `drop 2/8`…). */
export interface ConsoleMeta {
  /** Etiqueta tenue dibujada en el tono de acento. */
  key: string;
  /** Valor dibujado en el color de texto. */
  value: ComponentChildren;
  /** Se oculta primero en anchos estrechos (la cabecera guarda lo esencial). */
  optional?: boolean;
}

export interface ConsoleFrameProps {
  /** La aplicación embebida — lo que renderices dentro del tubo. */
  children: ComponentChildren;
  /** Marca arriba-izquierda. Un string se enciende como NeonSign; pasa un nodo
   *  para control total (p. ej. con flicker/letras rotas propias). */
  brand?: ComponentChildren;
  /** Pequeña coletilla en mayúsculas junto a la marca. */
  brandSub?: ComponentChildren;
  /** Readouts de cabecera, dibujados alineados a la derecha. */
  meta?: ConsoleMeta[];
  /** Chip de comando de conveniencia (el afford `/` o `⌘K`). */
  command?: { label?: string; onTrigger: () => void; ariaLabel?: string };
  /** Línea de estado / REPL inferior — típicamente un <ConsoleStatusBar>. */
  footer?: ComponentChildren;
  /** Estira al alto del viewport (menos la banda decoradora). Defecto true. */
  fullscreen?: boolean;
  /** Renderiza la capa CRT scanline / viñeta / glare (defecto true). */
  crt?: boolean;
  class?: string;
}

export function ConsoleFrame({
  children,
  brand,
  brandSub,
  meta,
  command,
  footer,
  fullscreen = true,
  crt = true,
  class: className,
}: ConsoleFrameProps) {
  const hasHeader = brand != null || brandSub != null || !!meta?.length || !!command;
  return (
    <div class={[styles.shell, fullscreen ? styles.fullscreen : "", className].filter(Boolean).join(" ")}>
      {hasHeader && (
        <header class={styles.header}>
          <div class={styles.brandWrap}>
            {typeof brand === "string" ? (
              <NeonSign as="span" class={styles.brand} tone="accent" flicker="subtle" text={brand} />
            ) : (
              brand
            )}
            {brandSub != null && <span class={styles.brandSub}>{brandSub}</span>}
          </div>

          {(!!meta?.length || command) && (
            <div class={styles.headMeta}>
              {meta?.map((m) => (
                <span key={m.key} class={[styles.metaItem, m.optional ? styles.optional : ""].filter(Boolean).join(" ")}>
                  <span class={styles.metaKey}>{m.key}</span>
                  <span class={styles.metaVal}>{m.value}</span>
                </span>
              ))}
              {command && (
                <button
                  type="button"
                  class={styles.kbdHint}
                  onClick={command.onTrigger}
                  aria-label={command.ariaLabel ?? "Enfocar búsqueda"}
                >
                  {command.label ?? "⌘K"}
                </button>
              )}
            </div>
          )}
        </header>
      )}

      <div class={styles.body}>{children}</div>

      {footer != null && <div class={styles.footer}>{footer}</div>}

      {crt && <div class={styles.scan} aria-hidden="true" />}
    </div>
  );
}
