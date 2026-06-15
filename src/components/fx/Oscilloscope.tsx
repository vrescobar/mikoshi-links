// Oscilloscope — osciloscopio de fósforo: traza una onda en <canvas> con
// persistencia (cada frame se atenúa el anterior, dejando una estela que
// decae como el fósforo analógico). El color de la traza se lee del tema en
// draw-time, así sigue los cambios de tema sin re-montar.
//
// Port SIMPLIFICADO de ~/projects/mikoshi-design/src/components/fx/Oscilloscope.tsx
// (React → Preact): se conserva el free-run de formas de onda y la persistencia;
// se omiten el morph entre figuras, la figura `skull` y el modo `analyser` de
// audio del original. Honra prefers-reduced-motion (pinta un único frame estático).
import { useEffect, useRef } from "preact/hooks";
import { useReducedMotion } from "../../lib/useReducedMotion";
import styles from "./Oscilloscope.module.css";

const TAU = Math.PI * 2;

/** Formas de onda 1D que barren de izquierda→derecha. */
export type Waveform = "composite" | "sine" | "square" | "sawtooth" | "triangle" | "pulse";

export interface OscilloscopeProps {
  /** Figura a trazar (defecto "composite"). */
  wave?: Waveform;
  /** Tono de la traza (defecto "accent"). */
  tone?: "accent" | "tertiary" | "danger" | "ok";
  /** Dibujar la retícula (defecto true). */
  grid?: boolean;
  /** Alto del canvas en px (defecto 120). El ancho sigue al contenedor. */
  height?: number;
  /**
   * Nonce de "ping": cada vez que cambia (p. ej. al pasar de página), la traza
   * pega un latigazo — sobre-amplitud + sobre-brillo que decae como el fósforo.
   * Señal visual de que han entrado datos nuevos. Ignorado bajo reduced-motion.
   */
  ping?: number;
  class?: string;
}

type Pt = [number, number]; // normalizado, x∈[-1,1] y∈[-1,1] (y arriba)

function frac(x: number): number {
  return x - Math.floor(x);
}

/** Evalúa una figura en el parámetro u∈[0,1] y el tick de animación t. */
function figure(wave: Waveform, u: number, t: number): Pt {
  const x = u * 2 - 1;
  switch (wave) {
    case "sine":
      return [x, Math.sin(u * TAU * 2 + t * 0.05) * 0.7];
    case "square":
      return [x, Math.sign(Math.sin(u * TAU * 2 + t * 0.04)) * 0.6];
    case "sawtooth":
      return [x, (frac(u * 2 + t * 0.006) * 2 - 1) * 0.62];
    case "triangle":
      return [x, (Math.abs(frac(u * 2 + t * 0.006) * 2 - 1) * 2 - 1) * 0.62];
    case "pulse":
      return [x, Math.sin(u * TAU * 6 - t * 0.06) * Math.exp(-(((u - 0.5) * 3) ** 2)) * 0.85];
    default:
      // Composite: dos senos + un bamboleo armónico lento (el free-run legado).
      return [
        x,
        Math.sin(u * Math.PI * 4 + t * 0.045) * 0.52 +
          Math.sin(u * Math.PI * 4 * 2.7 - t * 0.085) * 0.22 +
          Math.sin(u * Math.PI * 4 * 0.5 + t * 0.02) * 0.18,
      ];
  }
}

interface PaintOpts {
  w: number;
  h: number;
  dpr: number;
  points: Pt[];
  trace: string;
  gridColor: string;
  bg: string;
  grid: boolean;
  /** Atenúa el frame anterior (persistencia de fósforo) vs. borrado duro. */
  fade: boolean;
  /** Latigazo del ping (0 = en reposo): sobre-amplitud + sobre-brillo. */
  boost: number;
}

function paint(ctx: CanvasRenderingContext2D, o: PaintOpts): void {
  const { w, h, dpr } = o;
  const boost = o.boost ?? 0;

  ctx.globalAlpha = o.fade ? 0.22 : 1;
  ctx.fillStyle = o.bg;
  ctx.fillRect(0, 0, w, h);
  ctx.globalAlpha = 1;

  if (o.grid) {
    ctx.save();
    ctx.strokeStyle = o.gridColor;
    ctx.globalAlpha = 0.5;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 1; i < 10; i++) {
      const x = (w / 10) * i;
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
    }
    for (let i = 1; i < 4; i++) {
      const y = (h / 4) * i;
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
    ctx.stroke();
    ctx.restore();
  }

  ctx.strokeStyle = o.trace;
  ctx.lineWidth = (1.6 + boost * 1.4) * dpr;
  ctx.lineJoin = "round";
  ctx.shadowColor = o.trace;
  ctx.shadowBlur = (8 + boost * 22) * dpr;
  ctx.beginPath();
  // El ping sobre-amplifica la traza (hasta ~1.5×) además de sobre-brillarla.
  const ampY = h * 0.42 * (1 + boost * 0.55);
  const toCanvas = (p: Pt): [number, number] => [((p[0] + 1) / 2) * w, h / 2 - p[1] * ampY];
  for (let i = 0; i < o.points.length; i++) {
    const p = o.points[i];
    if (!p) continue;
    const [cx, cy] = toCanvas(p);
    if (i === 0) ctx.moveTo(cx, cy);
    else ctx.lineTo(cx, cy);
  }
  ctx.stroke();
  ctx.shadowBlur = 0;
}

const SAMPLES = 220;

/**
 * Osciloscopio de fósforo con persistencia. Free-run de la forma `wave`
 * seleccionada. Color de la traza leído del tema en draw-time. Bajo
 * prefers-reduced-motion pinta un único frame estático.
 */
export function Oscilloscope({
  wave = "composite",
  tone = "accent",
  grid = true,
  height = 120,
  ping,
  class: className,
}: OscilloscopeProps) {
  const reduced = useReducedMotion();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const waveRef = useRef<Waveform>(wave);
  waveRef.current = wave;
  // Envolvente del ping (0 = reposo). La sube a 1 el efecto de abajo y la
  // decae el bucle de animación frame a frame.
  const pingEnvRef = useRef(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;

    const resize = () => {
      canvas.width = Math.max(1, Math.floor(canvas.clientWidth * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const colors = () => {
      const s = getComputedStyle(canvas);
      return {
        trace: s.color,
        gridColor: s.getPropertyValue("--mks-border-strong").trim() || "#28384a",
        bg: s.backgroundColor || "rgb(6, 9, 12)",
      };
    };

    const figurePts = (w: Waveform, t: number): Pt[] => {
      const pts: Pt[] = [];
      for (let i = 0; i <= SAMPLES; i++) pts.push(figure(w, i / SAMPLES, t));
      return pts;
    };

    let raf = 0;
    let t = 0;

    const base = colors();
    paint(ctx, { w: canvas.width, h: canvas.height, dpr, points: figurePts(waveRef.current, 0), ...base, grid, fade: false, boost: 0 });

    if (reduced) {
      return () => {
        cancelAnimationFrame(raf);
        ro.disconnect();
      };
    }

    const frame = () => {
      const env = pingEnvRef.current;
      paint(ctx, {
        w: canvas.width,
        h: canvas.height,
        dpr,
        points: figurePts(waveRef.current, t),
        ...colors(),
        grid,
        fade: true,
        boost: env,
      });
      // Decaimiento de fósforo del latigazo (≈400ms a 60fps), con suelo a 0.
      pingEnvRef.current = env > 0.01 ? env * 0.9 : 0;
      t += 1;
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [grid, height, reduced]);

  // Bajo reduced motion el bucle no corre: un cambio de `wave` repinta aquí.
  useEffect(() => {
    if (!reduced) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const s = getComputedStyle(canvas);
    const points: Pt[] = [];
    for (let i = 0; i <= SAMPLES; i++) points.push(figure(wave, i / SAMPLES, 0));
    paint(ctx, {
      w: canvas.width,
      h: canvas.height,
      dpr,
      points,
      trace: s.color,
      gridColor: s.getPropertyValue("--mks-border-strong").trim() || "#28384a",
      bg: s.backgroundColor || "rgb(6, 9, 12)",
      grid,
      fade: false,
      boost: 0,
    });
  }, [reduced, wave, grid]);

  // Cada cambio de `ping` (salvo el montaje) dispara el latigazo. El bucle de
  // animación lo lee de pingEnvRef y lo decae. Bajo reduced-motion no hay bucle,
  // así que el ping se ignora (coherente con la preferencia del usuario).
  const pingMounted = useRef(false);
  useEffect(() => {
    if (!pingMounted.current) {
      pingMounted.current = true;
      return;
    }
    if (!reduced) pingEnvRef.current = 1;
  }, [ping, reduced]);

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label={`Oscilloscope trace — ${wave}`}
      class={[styles.scope, styles[tone], className].filter(Boolean).join(" ")}
      style={{ height }}
    />
  );
}
