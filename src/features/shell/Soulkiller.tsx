// Soulkiller — el ritual irreversible de NetFeed.
//
// Dos piezas:
//   · SoulConfirm   — el widget de confirmación (réplica Preact del
//     feedback-overlay--confirm "danger" de mikoshi-design): pregunta si de
//     verdad quieres lanzar el backup de conciencia, avisando de que NO hay
//     marcha atrás y puede causar daños irreversibles.
//   · SoulkillerDecay — si confirmas: lluvia de código tipo Matrix en CYAN sobre
//     fondo TRANSPARENTE (sólo las letras), la página deja de ser interactuable
//     y, poco a poco, toda la web (letras + fondo) se va desconfigurando y
//     oscureciendo hasta volverse ilegible y desaparecer. Estado terminal: no se
//     revierte hasta que el usuario refresca (F5). Cero persistencia, claro.
//
// 🔒 Fat-client: todo es estado React en RAM; un F5 lo borra. No toca backend.
import { useEffect, useRef } from "preact/hooks";
import { useReducedMotion } from "../../lib/useReducedMotion";
import { play } from "../../lib/bleep";
import styles from "./Soulkiller.module.css";

/* ── icono calavera (inline, mismo gesto que el SkullIcon de mikoshi-design) ── */
function SkullIcon({ size = 52, class: className }: { size?: number; class?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" class={className}>
      <path
        d="M12 2C7.03 2 3 5.8 3 10.5c0 2.6 1.26 4.65 3.2 6.02V19a2 2 0 0 0 2 2h.8v-2.2h1.5V21h3v-2.2h1.5V21h.8a2 2 0 0 0 2-2v-2.48c1.94-1.37 3.2-3.42 3.2-6.02C21 5.8 16.97 2 12 2Z"
        fill="currentColor"
        opacity="0.16"
      />
      <path
        d="M12 2.6C7.36 2.6 3.6 6.13 3.6 10.5c0 2.43 1.18 4.34 3 5.62a.6.6 0 0 1 .25.49V19a1.4 1.4 0 0 0 1.4 1.4h.2v-1.6a.6.6 0 0 1 .6-.6h1.5a.6.6 0 0 1 .6.6v1.6h1.7v-1.6a.6.6 0 0 1 .6-.6h1.5a.6.6 0 0 1 .6.6v1.6h.2a1.4 1.4 0 0 0 1.4-1.4v-2.39a.6.6 0 0 1 .25-.49c1.82-1.28 3-3.19 3-5.62 0-4.37-3.76-7.9-8.4-7.9Z"
        stroke="currentColor"
        stroke-width="1"
      />
      <circle cx="8.7" cy="10.7" r="2.1" fill="currentColor" />
      <circle cx="15.3" cy="10.7" r="2.1" fill="currentColor" />
      <path d="M12 13.4l-.9 2.1h1.8L12 13.4Z" fill="currentColor" />
    </svg>
  );
}

export interface SoulConfirmProps {
  open: boolean;
  onConfirm(): void;
  onCancel(): void;
}

/** Diálogo de confirmación "danger" antes del soulkiller. Esc / clic fuera /
 *  "Abortar" cancelan; el foco entra en Abortar (la opción segura). */
export function SoulConfirm({ open, onConfirm, onCancel }: SoulConfirmProps) {
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    // Bleep de apertura "danger" — igual que el ConfirmPanel de mikoshi-design.
    play("danger", 0.55);
    // Defer para ganar al render del backdrop; foco en la opción segura.
    const raf = requestAnimationFrame(() => cancelRef.current?.focus());
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCancel();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div
      class={styles.backdrop}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="soul-confirm-title"
        aria-describedby="soul-confirm-desc"
        class={styles.panel}
      >
        <div class={styles.body}>
          <header class={styles.header}>
            <div class={styles.icon} aria-hidden="true">
              <SkullIcon size={44} />
            </div>
            <div class={styles.headerText}>
              <p class={styles.kicker}>arasaka secure // neural extraction daemon · v2.0.77</p>
              <h2 id="soul-confirm-title" class={styles.title}>
                soulkiller
              </h2>
            </div>
          </header>
          {/* Cuerpo en clave terminal: transcript de una shell, no prosa de
              producto. El guiño de Johnny va en inglés, como susurro del sistema. */}
          <pre id="soul-confirm-desc" class={styles.term}>
            <span class={styles.prompt}>$ soulkiller --target=$USER --dest=mikoshi</span>
            {"\n\n"}
            <span class={styles.warn}>
              {"  "}WARN{"  "}lee y DESTRUYE el original. el engrama se copia; tú no vuelves.
            </span>
            {"\n"}
            <span class={styles.warn}>
              {"  "}WARN{"  "}proceso irreversible — el constructo puede corromperse.
            </span>
            {"\n\n"}
            <span class={styles.wink}>{"  "}// "wake the fuck up, samurai." — J. Silverhand</span>
            {"\n\n"}
            <span class={styles.ask}>
              {"  "}?{"  "}¿ejecutar extracción de conciencia? [y/N]{" "}
              <span class={styles.cursor} aria-hidden="true">
                █
              </span>
            </span>
          </pre>
          <footer class={styles.actions}>
            <button
              ref={cancelRef}
              type="button"
              class={`${styles.btn} ${styles.btnCancel}`}
              onMouseEnter={() => play("hover", 0.18)}
              onClick={() => {
                play("close", 0.5);
                onCancel();
              }}
            >
              [ N · abortar ]
            </button>
            <button
              type="button"
              class={`${styles.btn} ${styles.btnConfirm}`}
              onMouseEnter={() => play("hover", 0.18)}
              onClick={() => {
                play("error", 0.6);
                onConfirm();
              }}
            >
              [ y · flatline ]
            </button>
          </footer>
        </div>
      </div>
    </div>
  );
}

/* ── la lluvia de código en CYAN sobre fondo TRANSPARENTE ──────────────────── */
// Mismo motor que el MatrixRain original (rAF + DPR), con dos diferencias clave:
// color cyan y, sobre todo, NO pinta un fondo oscuro: borra ~8% por frame con
// `destination-out`, así los rastros se desvanecen pero el lienzo sigue
// transparente y se ve la web por debajo (hasta que el velo la apaga).
function CyanMatrix() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const fontSize = 16;
    const mono =
      getComputedStyle(canvas).getPropertyValue("--mks-font-mono").trim() ||
      "ui-monospace, monospace";
    const CYAN = "#22d3ee";
    const HEAD = "#d6fbff";
    const glyphs = "アァカサタナハマヤラワン0123456789::SOULKILLER:JOHNNY:ARASAKA:MIKOSHI:";

    let w = 0;
    let h = 0;
    let cols = 0;
    let drops: number[] = [];

    const resize = () => {
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cols = Math.ceil(w / fontSize);
      drops = Array.from({ length: cols }, () => Math.floor(Math.random() * -40));
    };
    resize();
    window.addEventListener("resize", resize);

    let raf = 0;
    const frame = () => {
      // Rastros SIN fondo: borra una fracción por frame (lienzo transparente).
      ctx.globalCompositeOperation = "destination-out";
      ctx.fillStyle = "rgba(0, 0, 0, 0.08)";
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = "source-over";
      ctx.font = `${fontSize}px ${mono}`;
      for (let i = 0; i < cols; i += 1) {
        const ch = glyphs.charAt(Math.floor(Math.random() * glyphs.length));
        const row = drops[i] ?? 0;
        const x = i * fontSize;
        const y = row * fontSize;
        ctx.fillStyle = HEAD;
        ctx.fillText(ch, x, y);
        ctx.fillStyle = CYAN;
        ctx.fillText(ch, x, y - fontSize);
        drops[i] = y > h && Math.random() > 0.975 ? 0 : row + 1;
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, []);

  return <canvas ref={ref} class={styles.matrix} aria-hidden="true" />;
}

/** El estado terminal: bloquea la página y la desintegra. No se revierte: vive
 *  hasta que el usuario refresca (no se desmonta por su cuenta). */
export function SoulkillerDecay() {
  const reduced = useReducedMotion();

  // Mientras dure, congela el scroll del documento (la web ya no se opera).
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  return (
    <div class={styles.decay} role="presentation">
      {/* Capa de corrupción: backdrop-filter creciente → las letras de la web se
          desconfiguran y se vuelven ilegibles. */}
      <div class={reduced ? styles.corruptReduced : styles.corrupt} aria-hidden="true" />
      {/* Velo: oscurece la web poco a poco hasta apagarla del todo. */}
      <div class={reduced ? styles.veilReduced : styles.veil} aria-hidden="true" />
      {/* La lluvia cyan, encima de todo (sólo letras, fondo transparente). */}
      {!reduced && <CyanMatrix />}
    </div>
  );
}
