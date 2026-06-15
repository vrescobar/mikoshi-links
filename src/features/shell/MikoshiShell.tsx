// MikoshiShell — el ShellProvider: el "sistema operativo" de NetFeed.
//
// La shell ES la web. Este Provider:
//   · monta el runtime del OS (useOsRuntime): VFS en RAM + dispatch + viewIntent
//     + consola, sobre el motor puro de ./kernel + ./commands + ./vfs.
//   · construye los HostEffects (los puentes al "hardware": osciloscopio,
//     encendido del tubo, reboot, Matrix, portapapeles, editor).
//   · orquesta la secuencia dramática `soulkiller` (Matrix → apagado → boot).
//   · expone TODO por contexto (useShell): los consumidores (NetFeed, ConsoleFrame,
//     BootGate) sólo leen.
//
// El motor puro vive en ficheros hermanos para que sea fácil de auditar:
//   ./types ./kernel ./commands ./vfs ./osRuntime
//
// 🔒 Regla de oro fat-client: todo corre en el navegador; sólo se LEE api.ts;
// rm/edit mutan únicamente RAM; F5 lo restaura. Cero backend, cero persistencia.
import type { ComponentChildren } from "preact";
import { createContext } from "preact";
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { Waveform } from "../../components/fx/Oscilloscope";
import type { BootLine } from "../../components/fx/BootSequence";
import type { ConsoleLine, HostEffects, ViewIntent } from "./types";
import type { LinkItem, Tag } from "../../lib/api";
import { useOsRuntime } from "./osRuntime";
import { Overlay } from "../../components/fx/Overlay";
import { useReducedMotion } from "../../lib/useReducedMotion";
import styles from "./MikoshiShell.module.css";

/* ════════════════════════════════════════════════════════════════════════
 * MatrixRain — lluvia de glifos a pantalla completa (<canvas>).
 *   Mismo patrón que Oscilloscope: rAF + DPR + color leído del tema.
 * ════════════════════════════════════════════════════════════════════════ */

function MatrixRain({ active }: { active: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!active) return;
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const fontSize = 16;
    const mono =
      getComputedStyle(canvas).getPropertyValue("--mks-font-mono").trim() ||
      "ui-monospace, monospace";
    const accent = getComputedStyle(canvas).getPropertyValue("--mks-accent").trim() || "#5eead4";
    const glyphs = "アァカサタナハマヤラワン0123456789::SILVERHAND:ARASAKA:SOULKILLER:JOHNNY:";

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
      ctx.fillStyle = "rgba(4, 7, 10, 0.16)";
      ctx.fillRect(0, 0, w, h);
      ctx.font = `${fontSize}px ${mono}`;
      for (let i = 0; i < cols; i += 1) {
        const ch = glyphs.charAt(Math.floor(Math.random() * glyphs.length));
        const row = drops[i] ?? 0;
        const x = i * fontSize;
        const y = row * fontSize;
        ctx.fillStyle = "#e8fff8";
        ctx.fillText(ch, x, y);
        ctx.fillStyle = accent;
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
  }, [active]);

  if (!active) return null;
  return <canvas ref={ref} class={styles.matrix} aria-hidden="true" />;
}

/* ════════════════════════════════════════════════════════════════════════
 * MikoshiTerminal — overlay-consola (E2/E3). Reutiliza <Overlay>; el scrollback
 * y el dispatch viven en el runtime. (E3 lo moverá inline al footer del tubo.)
 * ════════════════════════════════════════════════════════════════════════ */

const PROMPT = "johnny@mikoshi:~$";

function lineClass(kind: ConsoleLine["kind"]): string {
  switch (kind) {
    case "in":
      return styles.lineIn ?? "";
    case "err":
      return styles.lineErr ?? "";
    case "sys":
      return styles.lineSys ?? "";
    default:
      return "";
  }
}

function MikoshiTerminal({
  open,
  onClose,
  lines,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  lines: ConsoleLine[];
  onSubmit: (input: string) => void;
}) {
  const [input, setInput] = useState("");
  const [history, setHistory] = useState<string[]>([]);
  const [histIdx, setHistIdx] = useState(-1);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines, open]);

  const submit = useCallback(() => {
    const raw = input;
    setInput("");
    setHistIdx(-1);
    if (raw.trim()) setHistory((h) => [...h, raw]);
    onSubmit(raw);
  }, [input, onSubmit]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      submit();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!history.length) return;
      const idx = histIdx < 0 ? history.length - 1 : Math.max(0, histIdx - 1);
      setHistIdx(idx);
      setInput(history[idx] ?? "");
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (histIdx < 0) return;
      const idx = histIdx + 1;
      if (idx >= history.length) {
        setHistIdx(-1);
        setInput("");
      } else {
        setHistIdx(idx);
        setInput(history[idx] ?? "");
      }
    }
  };

  return (
    <Overlay title="mikoshi shell" open={open} onClose={onClose} labelId="mikoshi-shell">
      <div class={styles.term}>
        <div class={styles.scroll} ref={scrollRef}>
          {lines.map((l, i) => (
            <div key={i} class={`${styles.line} ${lineClass(l.kind)}`}>
              {l.kind === "in" ? <span class={styles.linePrompt}>{PROMPT} </span> : null}
              {l.text}
            </div>
          ))}
        </div>
        <div class={styles.inputRow}>
          <span class={styles.termPrompt} aria-hidden="true">
            {PROMPT}
          </span>
          <input
            type="text"
            class={styles.termInput}
            value={input}
            onInput={(e) => setInput((e.target as HTMLInputElement).value)}
            onKeyDown={onKeyDown}
            autoFocus
            spellcheck={false}
            autocomplete="off"
            aria-label="Línea de órdenes"
          />
        </div>
      </div>
    </Overlay>
  );
}

/* ════════════════════════════════════════════════════════════════════════
 * Contexto: el estado del OS que consumen los componentes existentes.
 * ════════════════════════════════════════════════════════════════════════ */

/** Orden imperativa de encendido: ConsoleFrame "pulsa su botón" al cambiar el
 *  token (su estado interno sigue siendo la fuente de verdad). */
export interface PowerCmd {
  on: boolean;
  token: number;
}

export interface ShellState {
  // ── easter egg / terminal ──
  terminalOpen: boolean;
  openTerminal(): void;
  // ── efectos visibles por el footer / chasis / boot ──
  scopeOverride: { wave: Waveform; ping: number } | null;
  powerCmd: PowerCmd | null;
  bootReplay: { token: number; extraLines: BootLine[] } | null;
  matrixActive: boolean;
  // ── runtime del OS ──
  /** Ejecuta una línea de órdenes (lo usan los botones de NetFeed y el terminal). */
  dispatch(input: string, opts?: { echo?: boolean }): void;
  /** La vista actual fijada por `display`. */
  viewIntent: ViewIntent | null;
  consoleLines: ConsoleLine[];
  clearConsole(): void;
  osReady: boolean;
  osError: string | null;
  corpus: LinkItem[];
  tags: Tag[];
  /** Nonce que sube en cada cambio de vista/VFS. */
  rev: number;
}

const NOOP: ShellState = {
  terminalOpen: false,
  openTerminal: () => {},
  scopeOverride: null,
  powerCmd: null,
  bootReplay: null,
  matrixActive: false,
  dispatch: () => {},
  viewIntent: null,
  consoleLines: [],
  clearConsole: () => {},
  osReady: false,
  osError: null,
  corpus: [],
  tags: [],
  rev: 0,
};

const ShellContext = createContext<ShellState>(NOOP);

/** Hook de acceso. Sin Provider devuelve un estado inerte (no rompe en tests). */
export function useShell(): ShellState {
  return useContext(ShellContext);
}

const SILVERHAND_LINE: BootLine = {
  text: "SilverhandEneagram.service ......... ",
  status: "ok",
};

/* ════════════════════════════════════════════════════════════════════════
 * ShellProvider — orquesta efectos + runtime y lo expone por contexto.
 * ════════════════════════════════════════════════════════════════════════ */

export function ShellProvider({ children }: { children: ComponentChildren }) {
  const reduced = useReducedMotion();
  const [terminalOpen, setTerminalOpen] = useState(false);
  const [scopeOverride, setScopeOverride] = useState<{ wave: Waveform; ping: number } | null>(null);
  const [powerCmd, setPowerCmd] = useState<PowerCmd | null>(null);
  const [bootReplay, setBootReplay] = useState<{ token: number; extraLines: BootLine[] } | null>(
    null,
  );
  const [matrixActive, setMatrixActive] = useState(false);
  // Editor (E6): id del artículo en edición, o null. La UI llega en E6.
  const [, setEditorId] = useState<string | null>(null);

  const powerTok = useRef(0);
  const bootTok = useRef(0);
  const timers = useRef<number[]>([]);
  useEffect(
    () => () => {
      timers.current.forEach((t) => clearTimeout(t));
    },
    [],
  );

  const pressPower = useCallback((on: boolean) => {
    powerTok.current += 1;
    setPowerCmd({ on, token: powerTok.current });
  }, []);

  const triggerReboot = useCallback((extra: BootLine[] = []) => {
    bootTok.current += 1;
    setBootReplay({ token: bootTok.current, extraLines: extra });
  }, []);

  const runSoulkiller = useCallback(() => {
    if (reduced) {
      triggerReboot([SILVERHAND_LINE]);
      return;
    }
    const t0 = window.setTimeout(() => {
      setTerminalOpen(false);
      setMatrixActive(true);
      pressPower(false);
    }, 700);
    const t1 = window.setTimeout(() => {
      setMatrixActive(false);
      pressPower(true);
      triggerReboot([SILVERHAND_LINE]);
    }, 700 + 2000);
    timers.current.push(t0, t1);
  }, [reduced, pressPower, triggerReboot]);

  // Los "puentes al hardware" que el kernel invoca por ctx.fx.
  const hostFx = useMemo<HostEffects>(
    () => ({
      setWave: (wave) => setScopeOverride((o) => ({ wave, ping: (o?.ping ?? 0) + 1 })),
      ping: () => setScopeOverride((o) => (o ? { ...o, ping: o.ping + 1 } : o)),
      setCrt: (on) => pressPower(on),
      reboot: () => triggerReboot(),
      soulkiller: runSoulkiller,
      openExternal: (url) => {
        try {
          window.open(url, "_blank", "noopener,noreferrer");
        } catch {
          /* popups bloqueados: nada que hacer */
        }
      },
      copyToClipboard: (text) => {
        try {
          void navigator.clipboard?.writeText(text);
          return true;
        } catch {
          return false;
        }
      },
      openEditor: (id) => setEditorId(id),
    }),
    [pressPower, triggerReboot, runSoulkiller],
  );

  const os = useOsRuntime(hostFx);

  const openTerminal = useCallback(() => setTerminalOpen(true), []);
  const closeTerminal = useCallback(() => setTerminalOpen(false), []);
  const onTerminalSubmit = useCallback((input: string) => void os.dispatch(input), [os]);

  const value = useMemo<ShellState>(
    () => ({
      terminalOpen,
      openTerminal,
      scopeOverride,
      powerCmd,
      bootReplay,
      matrixActive,
      dispatch: (input, opts) => void os.dispatch(input, opts),
      viewIntent: os.viewIntent,
      consoleLines: os.consoleLines,
      clearConsole: os.clearConsole,
      osReady: os.ready,
      osError: os.error,
      corpus: os.corpus,
      tags: os.tags,
      rev: os.rev,
    }),
    [terminalOpen, openTerminal, scopeOverride, powerCmd, bootReplay, matrixActive, os],
  );

  return (
    <ShellContext.Provider value={value}>
      {children}
      <MatrixRain active={matrixActive} />
      <MikoshiTerminal
        open={terminalOpen}
        onClose={closeTerminal}
        lines={os.consoleLines}
        onSubmit={onTerminalSubmit}
      />
    </ShellContext.Provider>
  );
}
