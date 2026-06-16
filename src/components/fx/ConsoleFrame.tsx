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
import type { ComponentChildren, RefObject } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { useReducedMotion } from "../../lib/useReducedMotion";
import { useFxEnabled } from "../../lib/fxPrefs";
import { useShell } from "../../features/shell/MikoshiShell";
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
  /** Capa que cubre la pantalla DENTRO del tubo (p. ej. el boot). Se oculta
   *  cuando el tubo está apagado. */
  overlay?: ComponentChildren;
  /** Notifica cuando el encendido del tubo cambia (⏻ o la orden crt). La Máquina
   *  lo usa para arrancar el boot al encender. */
  onPowerChange?: (on: boolean) => void;
  /** Estira al alto del viewport (menos la banda decoradora). Defecto true. */
  fullscreen?: boolean;
  /** Renderiza la capa CRT scanline / viñeta / glare (defecto true). */
  crt?: boolean;
  /** Botón de encendido del tubo (animación clásica on/off). Defecto true. */
  powerToggle?: boolean;
  /** Ref al contenedor con scroll (la "pantalla"): permite a la app embebida
   *  hacer scroll-to-top al pasar de página o abrir una ficha. */
  bodyRef?: RefObject<HTMLDivElement>;
  class?: string;
}

type PowerPhase = "on" | "off" | "powering-on" | "powering-off";

export function ConsoleFrame({
  children,
  brand,
  brandSub,
  meta,
  command,
  footer,
  overlay,
  onPowerChange,
  fullscreen = true,
  crt = true,
  powerToggle = true,
  bodyRef,
  class: className,
}: ConsoleFrameProps) {
  const reduced = useReducedMotion();
  const fxOn = useFxEnabled();
  const hasHeader = brand != null || brandSub != null || !!meta?.length || !!command;

  // Easter egg: la micro-shell puede "pulsar" el botón de encendido (crt on/off,
  // soulkiller). Es una orden imperativa por token; el estado `powered` interno
  // sigue siendo la fuente de verdad, así el botón ⏻ manual no se ve afectado.
  const { powerCmd, dispatch } = useShell();

  // Estado de encendido del tubo. Al alternar, anima la transición CRT clásica:
  // on = una línea brillante que se expande a imagen; off = la imagen colapsa a
  // una línea y luego a un punto que se apaga.
  const [powered, setPowered] = useState(true);
  const prev = useRef(powered);
  // Arranca encendiéndose: la animación de turn-on del CRT corre en CADA carga
  // de la web (no sólo con el boot o el botón). Bajo reduced-motion, ya "on".
  const [phase, setPhase] = useState<PowerPhase>(reduced ? "on" : "powering-on");

  // Al montar: si arrancamos en "powering-on", asienta a "on" al acabar.
  useEffect(() => {
    if (reduced) return;
    const t = setTimeout(() => setPhase((ph) => (ph === "powering-on" ? "on" : ph)), 480);
    return () => clearTimeout(t);
    // Sólo al montar (turn-on inicial). Los toggles los gestiona el efecto de abajo.
  }, []);

  // Notifica el cambio de encendido (la Máquina arranca el boot al encender).
  const onPowerChangeRef = useRef(onPowerChange);
  onPowerChangeRef.current = onPowerChange;

  // Transición al alternar el botón de encendido (ignora el montaje vía prev).
  useEffect(() => {
    if (prev.current === powered) return;
    prev.current = powered;
    onPowerChangeRef.current?.(powered);
    if (reduced) {
      setPhase(powered ? "on" : "off");
      return;
    }
    if (powered) {
      setPhase("powering-on");
      const t = setTimeout(() => setPhase("on"), 480);
      return () => clearTimeout(t);
    }
    setPhase("powering-off");
    const t = setTimeout(() => setPhase("off"), 420);
    return () => clearTimeout(t);
  }, [powered, reduced]);

  // Orden imperativa de la shell: al cambiar el token, "pulsa" el encendido.
  const lastPowerTok = useRef(0);
  useEffect(() => {
    if (!powerCmd || powerCmd.token === lastPowerTok.current) return;
    lastPowerTok.current = powerCmd.token;
    setPowered(powerCmd.on);
  }, [powerCmd]);

  const phaseClass =
    phase === "powering-on"
      ? styles.poweringOn
      : phase === "powering-off"
        ? styles.poweringOff
        : phase === "off"
          ? styles.off
          : "";

  return (
    <div class={[styles.shell, fullscreen ? styles.fullscreen : "", className].filter(Boolean).join(" ")}>
      {/* Toggle de efectos visuales: modo plano y legible (apaga glitch/glow/
          scanlines/animaciones). NO muta estado suelto: DESPACHA la orden por el
          kernel (`fx on|off`), igual que toda acción de NetFeed, así se ve en la
          consola como un comando ejecutado. */}
      <button
        type="button"
        class={[styles.fx, fxOn ? "" : styles.fxOff].filter(Boolean).join(" ")}
        onClick={() => dispatch(fxOn ? "fx off" : "fx on")}
        aria-pressed={fxOn}
        aria-label={fxOn ? "Desactivar efectos visuales" : "Activar efectos visuales"}
        title={fxOn ? "Desactivar efectos visuales" : "Activar efectos visuales"}
      >
        ✦
      </button>

      {powerToggle && (
        <button
          type="button"
          class={[styles.power, powered ? "" : styles.powerOff].filter(Boolean).join(" ")}
          onClick={() => setPowered((p) => !p)}
          aria-pressed={powered}
          aria-label={powered ? "Apagar el tubo" : "Encender el tubo"}
          title={powered ? "Apagar el tubo" : "Encender el tubo"}
        >
          ⏻
        </button>
      )}

      <div class={[styles.tube, phaseClass].filter(Boolean).join(" ")} aria-hidden={phase === "off"}>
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
                  <span
                    key={m.key}
                    class={[styles.metaItem, m.optional ? styles.optional : ""].filter(Boolean).join(" ")}
                  >
                    <span class={styles.metaKey}>{m.key}</span>
                    <span class={styles.metaVal}>{m.value}</span>
                  </span>
                ))}
                {command && (
                  <button
                    type="button"
                    class={styles.kbdHint}
                    onClick={command.onTrigger}
                    aria-label={command.ariaLabel ?? "Abrir búsqueda"}
                  >
                    {command.label ?? "⌘K"}
                  </button>
                )}
              </div>
            )}
          </header>
        )}

        <div class={styles.body} ref={bodyRef}>{children}</div>

        {footer != null && <div class={styles.footer}>{footer}</div>}

        {/* Capa de pantalla (boot) DENTRO del tubo; oculta con el tubo apagado. */}
        {overlay != null && phase !== "off" && <div class={styles.overlay}>{overlay}</div>}

        {crt && <div class={styles.scan} aria-hidden="true" />}
      </div>
    </div>
  );
}
