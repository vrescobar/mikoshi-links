// GlitchImage — foto dentro de un marco HUD con CRT + corrupción RGB-split.
// Portado de ~/projects/mikoshi-design/src/components/fx/GlitchImage.tsx (React →
// Preact: className→class, ReactNode→ComponentChildren, hooks de preact). Añade
// `broken` para FORZAR el estado "SIGNAL LOST" (el 404 del visor) sin depender de
// un fallo de carga real.
//
// Por defecto `glitch="random"`: cada montaje tira el dado — 10% sale corrupto
// (glitch low constante), 90% tubo CRT limpio; siempre con ignición de tubo. Como
// cada `display` de una imagen re-monta el componente, el glitch es aleatorio cada
// vez (lo que pide el easter egg).
//
// `glitch="random-feed"`: para el visor de fotos. En vez del dado binario de
// `random`, tira UNO de TODOS los glitches disponibles (always/interval × low/
// medium/high) o NINGUNO, ponderado para que lo más común sea el tubo limpio.
// Cada `display` de una foto re-monta → un glitch (o ninguno) distinto cada vez.
import type { ComponentChildren, JSX } from "preact";
import { useState } from "preact/hooks";
import { useReducedMotion } from "../../lib/useReducedMotion";
import { GlitchText } from "./GlitchText";
import styles from "./GlitchImage.module.css";

export type GlitchImageTrigger = "hover" | "always" | "interval" | "none" | "random" | "random-feed";
export type GlitchImageIntensity = "low" | "medium" | "high";

/** Presets que `random-feed` sortea (uno por montaje). Pesado hacia "sin glitch":
 *  la mayoría de las cargas es un tubo limpio, y de vez en cuando cae uno de los
 *  glitches —constante o en ráfagas, de suave a fuerte—. `hover` queda fuera (no
 *  hay puntero en el visor). El orden/repetición fija el peso. */
const RANDOM_FEED_PRESETS: ReadonlyArray<{
  trigger: Exclude<GlitchImageTrigger, "random" | "random-feed">;
  intensity: GlitchImageIntensity;
}> = [
  { trigger: "none", intensity: "low" }, //  ┐
  { trigger: "none", intensity: "low" }, //  ├─ ~43% limpio (lo más común)
  { trigger: "none", intensity: "low" }, //  ┘
  { trigger: "interval", intensity: "low" }, // ráfagas suaves
  { trigger: "interval", intensity: "medium" }, // ráfagas marcadas
  { trigger: "always", intensity: "low" }, // corrupción constante suave
  { trigger: "always", intensity: "medium" }, // corrupción constante marcada
];

export interface GlitchImageProps {
  src?: string;
  alt?: string;
  children?: ComponentChildren;
  glitch?: GlitchImageTrigger;
  intensity?: GlitchImageIntensity;
  crt?: boolean;
  flicker?: boolean;
  powerOn?: boolean;
  sheen?: boolean;
  brackets?: boolean;
  caption?: ComponentChildren;
  fit?: "cover" | "contain";
  aspectRatio?: JSX.CSSProperties["aspectRatio"];
  loading?: "lazy" | "eager";
  /** Fuerza el estado "SIGNAL LOST" (404 del visor). */
  broken?: boolean;
  class?: string;
}

const INTENSITY_CLASS: Record<GlitchImageIntensity, string> = {
  low: styles.low ?? "",
  medium: styles.medium ?? "",
  high: styles.high ?? "",
};

export function GlitchImage({
  src,
  alt,
  children,
  glitch = "random",
  intensity = "medium",
  crt = true,
  flicker = false,
  powerOn = true,
  sheen = false,
  brackets = true,
  caption,
  fit = "cover",
  aspectRatio,
  loading,
  broken: forceBroken = false,
  class: className,
}: GlitchImageProps) {
  const reduced = useReducedMotion();
  const [imgError, setImgError] = useState(false);
  const broken = forceBroken || imgError;
  // Una tirada por montaje — initializer perezoso para que los re-render no cambien el veredicto.
  const [roll] = useState(() => Math.random());

  const animated = !reduced;
  let resolvedGlitch: Exclude<GlitchImageTrigger, "random" | "random-feed">;
  let resolvedIntensity: GlitchImageIntensity;
  if (glitch === "random") {
    resolvedGlitch = roll < 0.1 ? "always" : "none";
    resolvedIntensity = "low";
  } else if (glitch === "random-feed") {
    const preset =
      RANDOM_FEED_PRESETS[Math.floor(roll * RANDOM_FEED_PRESETS.length)] ?? RANDOM_FEED_PRESETS[0];
    resolvedGlitch = preset.trigger;
    resolvedIntensity = preset.intensity;
  } else {
    resolvedGlitch = glitch;
    resolvedIntensity = intensity;
  }
  const trigger = animated ? resolvedGlitch : "none";

  const frameClass = [
    styles.frame,
    trigger === "hover" && styles.hover,
    trigger === "always" && styles.always,
    trigger === "interval" && styles.interval,
    INTENSITY_CLASS[resolvedIntensity],
    animated && powerOn && styles.powerOn,
    className,
  ]
    .filter(Boolean)
    .join(" ");

  const imgClass = `${styles.img} ${fit === "contain" ? styles.contain : styles.cover}`;

  return (
    <figure class={frameClass}>
      <div class={styles.stage} style={aspectRatio != null ? { aspectRatio } : undefined}>
        {broken ? (
          <div class={styles.lost} role="img" aria-label={alt}>
            <GlitchText
              text="SIGNAL LOST"
              trigger={animated ? "interval" : "hover"}
              class={styles.lostText}
            />
            <span class={styles.lostSub}>{"// FEED INTERRUPTED · NO CARRIER"}</span>
          </div>
        ) : src != null ? (
          <>
            <img
              class={imgClass}
              src={src}
              alt={alt ?? ""}
              loading={loading}
              onError={() => setImgError(true)}
            />
            {animated && trigger !== "none" ? (
              <>
                <span aria-hidden="true" class={`${styles.ghost} ${styles.ghostA}`}>
                  <img class={imgClass} src={src} alt="" loading={loading} />
                </span>
                <span aria-hidden="true" class={`${styles.ghost} ${styles.ghostB}`}>
                  <img class={imgClass} src={src} alt="" loading={loading} />
                </span>
              </>
            ) : null}
          </>
        ) : (
          <>
            <div class={styles.content}>{children}</div>
            {animated && trigger !== "none" ? <span aria-hidden="true" class={styles.bars} /> : null}
          </>
        )}
        {crt ? <span aria-hidden="true" class={styles.scanlines} /> : null}
        {crt && animated && flicker && !broken ? (
          <span aria-hidden="true" class={styles.flicker} />
        ) : null}
        {crt ? <span aria-hidden="true" class={styles.vignette} /> : null}
        {animated && sheen && !broken ? <span aria-hidden="true" class={styles.sheen} /> : null}
        {brackets ? (
          <>
            <span aria-hidden="true" class={styles.bracketTL} />
            <span aria-hidden="true" class={styles.bracketBR} />
          </>
        ) : null}
      </div>
      {caption != null ? <figcaption class={styles.caption}>{caption}</figcaption> : null}
    </figure>
  );
}
