// bleep.ts — bleeps sintetizados en el navegador, sin assets binarios:
// OscillatorNode + GainNode con envolventes de <200ms. El AudioContext se crea
// perezoso y se desbloquea con el primer gesto del usuario (los navegadores
// bloquean el audio hasta entonces).
//
// Portado de ~/projects/mikoshi-design/src/lib/bleepEngine.ts (mismas envolventes
// → mismo sonido). Aquí sólo se usan los bleeps del confirm de soulkiller
// (danger/close/error/hover), pero se conserva el set para reutilizar.

export type BleepKind =
  | "click"
  | "hover"
  | "success"
  | "error"
  | "info"
  | "open"
  | "close"
  | "danger";

interface Tone {
  type: OscillatorType;
  start: number; // Hz
  end?: number; // Hz (rampa)
  attack: number; // s
  release: number; // s
  peak: number; // 0..1
}

const TONES: Record<BleepKind, Tone[]> = {
  click: [{ type: "square", start: 880, attack: 0.001, release: 0.045, peak: 0.22 }],
  hover: [{ type: "sine", start: 1400, attack: 0.001, release: 0.04, peak: 0.1 }],
  success: [
    { type: "sine", start: 660, attack: 0.001, release: 0.08, peak: 0.22 },
    { type: "sine", start: 990, attack: 0.001, release: 0.1, peak: 0.22 },
  ],
  error: [{ type: "square", start: 220, end: 160, attack: 0.005, release: 0.22, peak: 0.26 }],
  info: [{ type: "sine", start: 990, attack: 0.002, release: 0.07, peak: 0.18 }],
  /** Modal open — arpegio ascendente. */
  open: [
    { type: "triangle", start: 440, attack: 0.001, release: 0.06, peak: 0.18 },
    { type: "triangle", start: 660, attack: 0.001, release: 0.06, peak: 0.18 },
    { type: "triangle", start: 880, attack: 0.001, release: 0.1, peak: 0.18 },
  ],
  /** Modal close — descendente. */
  close: [
    { type: "sine", start: 660, attack: 0.001, release: 0.06, peak: 0.16 },
    { type: "sine", start: 440, attack: 0.001, release: 0.1, peak: 0.16 },
  ],
  /** Danger modal open — drone grave y ominoso. */
  danger: [
    { type: "square", start: 110, end: 90, attack: 0.01, release: 0.4, peak: 0.22 },
    { type: "triangle", start: 220, end: 165, attack: 0.005, release: 0.35, peak: 0.16 },
  ],
};

let ctxSingleton: AudioContext | null = null;
let unlockBound = false;

function getContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (ctxSingleton) return ctxSingleton;
  const AC =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  try {
    ctxSingleton = new AC();
  } catch {
    ctxSingleton = null;
  }
  return ctxSingleton;
}

/** Los navegadores suspenden el AudioContext hasta un gesto del usuario. Atamos
 *  un listener (pointerdown/keydown/touchstart) que lo reanuda. Idempotente. */
export function bindAutoUnlock(): void {
  if (unlockBound || typeof window === "undefined") return;
  unlockBound = true;
  const unlock = () => {
    const ctx = getContext();
    if (ctx && ctx.state === "suspended") void ctx.resume().catch(() => {});
  };
  window.addEventListener("pointerdown", unlock, { passive: true });
  window.addEventListener("keydown", unlock, { passive: true });
  window.addEventListener("touchstart", unlock, { passive: true });
}

function playTone(ctx: AudioContext, tone: Tone, offset: number, volume: number): number {
  const now = ctx.currentTime + offset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = tone.type;
  osc.frequency.setValueAtTime(tone.start, now);
  if (tone.end !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(
      Math.max(1, tone.end),
      now + tone.attack + tone.release,
    );
  }
  gain.gain.setValueAtTime(0, now);
  gain.gain.linearRampToValueAtTime(tone.peak * volume, now + tone.attack);
  gain.gain.exponentialRampToValueAtTime(
    Math.max(0.0001, tone.peak * volume * 0.001),
    now + tone.attack + tone.release,
  );
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + tone.attack + tone.release + 0.02);
  return tone.attack + tone.release;
}

/** Un blip puntual (monitor cardíaco) en `at` segundos absolutos del contexto. */
function blip(ctx: AudioContext, freq: number, at: number, release: number, peak: number): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "sine";
  osc.frequency.setValueAtTime(freq, at);
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(peak, at + 0.004);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, peak * 0.001), at + 0.004 + release);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(at);
  osc.stop(at + 0.004 + release + 0.02);
}

/** Tono continuo y plano (la "raya" del flatline) que se sostiene y se apaga. */
function flat(ctx: AudioContext, freq: number, at: number, dur: number, peak: number): void {
  // Dos osciladores ligeramente desafinados → el zumbido metálico del monitor.
  for (const f of [freq, freq * 1.005]) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(f, at);
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(peak, at + 0.05);
    gain.gain.setValueAtTime(peak, at + dur - 0.6);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(at);
    osc.stop(at + dur + 0.02);
  }
}

/** El flatline del soulkiller: latidos del monitor que se aceleran, se
 *  entrecortan y caen a un tono plano continuo. El sonido de "matar el alma".
 *  No-op si el AudioContext aún no se ha desbloqueado. */
export function playFlatline(volume = 1): void {
  if (volume <= 0) return;
  const ctx = getContext();
  if (!ctx || ctx.state !== "running") return;
  const t0 = ctx.currentTime + 0.02;
  // Latidos acelerando (intervalos decrecientes): pánico → taquicardia.
  const beats = [0, 0.62, 1.16, 1.56, 1.84, 2.04, 2.18, 2.28];
  for (const dt of beats) {
    blip(ctx, 988, t0 + dt, 0.085, 0.24 * volume);
  }
  // …y la raya: tono plano sostenido ~3.4s que se desvanece.
  flat(ctx, 988, t0 + 2.42, 3.4, 0.16 * volume);
}

/** Reproduce un bleep. No-op si el contexto aún está suspendido (autoplay): el
 *  desbloqueo lo reanuda en el primer gesto y las llamadas posteriores suenan. */
export function play(kind: BleepKind, volume = 1): void {
  if (volume <= 0) return;
  const ctx = getContext();
  if (!ctx || ctx.state !== "running") return;
  let offset = 0;
  for (const t of TONES[kind]) {
    const duration = playTone(ctx, t, offset, volume);
    offset += duration * 0.6; // escalona los arpegios
  }
}
