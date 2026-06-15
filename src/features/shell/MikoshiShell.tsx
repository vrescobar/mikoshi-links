// MikoshiShell — el EASTER EGG del footer: una micro-shell de verdad.
//
// El prompt "$" del raíl inferior (ConsoleStatusBar) parecía una terminal pero
// era decorativo. Aquí se vuelve real: un overlay-terminal con scrollback,
// historial (↑/↓) y un registro de órdenes temáticas (universo Cyberpunk /
// Arasaka / Silverhand). TODO vive en este único fichero para que sea fácil de
// auditar: tipos, sistema de ficheros virtual, registro de comandos, el runner,
// la lluvia Matrix en <canvas>, el overlay-terminal y el Provider de contexto
// que orquesta los efectos (osciloscopio, encendido del CRT, reinicio del boot).
//
// Cómo se descubre: clic en el prompt "$" del footer, o la tecla `.
// Cómo se cablea (cambios mínimos en componentes existentes):
//   · App        → envuelve el árbol en <ShellProvider>.
//   · ConsoleFrame → lee `powerCmd` y "pulsa" su botón de encendido (crt on/off).
//   · BootGate    → lee `bootReplay` y re-arranca la secuencia con una línea extra.
//   · NetFeed     → abre el terminal y, si hay `scopeOverride`, fija la figura
//                   del osciloscopio del footer.
//
// Regla de oro: no se toca mikoshi. Los datos de `uptime` salen del PROPIO
// backend vía src/lib/api.ts (el único camino de datos sancionado).
import type { ComponentChildren } from "preact";
import { createContext } from "preact";
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { api } from "../../lib/api";
import type { Waveform } from "../../components/fx/Oscilloscope";
import type { BootLine } from "../../components/fx/BootSequence";
import { Overlay } from "../../components/fx/Overlay";
import { useReducedMotion } from "../../lib/useReducedMotion";
import styles from "./MikoshiShell.module.css";

/* ════════════════════════════════════════════════════════════════════════
 * 1. Tipos
 * ════════════════════════════════════════════════════════════════════════ */

/** Las acciones del "mundo real" que una orden puede disparar (las provee el
 *  ShellProvider; tocan el osciloscopio, el tubo CRT y el reinicio). */
export interface ShellEffects {
  /** Fija la figura del osciloscopio del footer (orden `scope`). */
  setWave(wave: Waveform): void;
  /** Latigazo del osciloscopio (señal de "ha pasado algo"). */
  ping(): void;
  /** Enciende/apaga el tubo CRT — "pulsa" el botón ⏻ de ConsoleFrame. */
  setCrt(on: boolean): void;
  /** La secuencia dramática: Matrix → apagado → reboot con línea nueva. */
  soulkiller(): void;
}

/** Contexto que recibe cada orden al ejecutarse. */
interface RunCtx {
  fx: ShellEffects;
  /** Limpia el scrollback del terminal (orden `clear`). La provee el terminal. */
  clearScreen(): void;
}

/** Resultado de una orden: líneas a imprimir (o nada). Puede ser async. */
type CmdResult = string[] | Promise<string[]> | void;

interface Command {
  name: string;
  /** Resumen de una línea para `help`. */
  summary: string;
  run(args: string[], ctx: RunCtx): CmdResult;
}

/** Una línea del scrollback del terminal. */
interface ShellLine {
  kind: "in" | "out" | "err" | "sys";
  text: string;
}

/* ════════════════════════════════════════════════════════════════════════
 * 2. Sistema de ficheros virtual (sólo lectura)
 * ════════════════════════════════════════════════════════════════════════ */

const VFS: Record<string, string> = {
  "/etc/salmorejo.conf": [
    "# /etc/salmorejo.conf — receta canónica (no editar en caliente)",
    "[base]",
    "tomate_maduro     = 1000g   # pera, bien rojo",
    "pan_telera        = 200g    # del día anterior, sin corteza",
    "ajo               = 1diente # con moderación, cunde",
    "aceite_oliva_virg = 100ml   # AOVE, en hilo, emulsionando",
    "vinagre_jerez     = 10ml",
    "sal               = al_gusto",
    "",
    "[topping]",
    "huevo_duro        = picado",
    "jamon             = tacos",
    "",
    "# nota: servir MUY frío. El salmorejo perfecto no se negocia.",
  ].join("\n"),
  "/etc/motd": [
    "  Netfeed Salmorejo Perfecto — nodo independiente.",
    "  Sin cuentas. Sin cookies. Sin telemetría. Sólo enlaces.",
    "  \"La información quiere ser fría.\"",
  ].join("\n"),
  "/home/johnny/README": [
    "Si estás leyendo esto, ya sabes demasiado.",
    "Prueba 'soulkiller' si te atreves. — J.S.",
  ].join("\n"),
};

const VFS_PATHS = Object.keys(VFS).sort();

/* ════════════════════════════════════════════════════════════════════════
 * 3. Registro de órdenes — añade aquí nuevas (la gracia del diseño propio).
 * ════════════════════════════════════════════════════════════════════════ */

const WAVES: Waveform[] = ["composite", "sine", "square", "sawtooth", "triangle", "pulse"];

/** Días → texto humano ("3 días, 4 h"). */
function humanizeUptime(ms: number): string {
  const totalMin = Math.max(0, Math.floor(ms / 60000));
  const days = Math.floor(totalMin / 1440);
  const hours = Math.floor((totalMin % 1440) / 60);
  if (days > 0) return `${days} día${days === 1 ? "" : "s"}, ${hours} h`;
  const mins = totalMin % 60;
  return `${hours} h, ${mins} min`;
}

const COMMANDS: Command[] = [
  {
    name: "help",
    summary: "lista las órdenes disponibles",
    run: () => [
      "órdenes disponibles:",
      ...COMMANDS.map((c) => `  ${c.name.padEnd(11)} ${c.summary}`),
      "",
      "navega el historial con ↑/↓ · cierra con ESC",
    ],
  },
  {
    name: "whoami",
    summary: "identidad de la sesión",
    run: () => ["johnny@mikoshi.arasaka"],
  },
  {
    name: "ls",
    summary: "lista el sistema de ficheros",
    run: (args) => {
      const prefix = args[0];
      const hits = prefix ? VFS_PATHS.filter((p) => p.startsWith(prefix)) : VFS_PATHS;
      return hits.length ? hits : [`ls: ${prefix}: No existe el fichero o el directorio`];
    },
  },
  {
    name: "cat",
    summary: "imprime un fichero (prueba /etc/salmorejo.conf)",
    run: (args) => {
      if (args.length === 0) return ["uso: cat <fichero>"];
      return args.flatMap((path) => {
        const file = VFS[path];
        if (file == null) return [`cat: ${path}: No existe el fichero o el directorio`];
        return file.split("\n");
      });
    },
  },
  {
    name: "pwd",
    summary: "directorio actual",
    run: () => ["/home/johnny"],
  },
  {
    name: "uptime",
    summary: "tiempo y volumen del archivo",
    run: async () => {
      try {
        const [{ days }, stats] = await Promise.all([api.days(), api.stats()]);
        if (!days.length) return ["uptime: archivo vacío — aún no hay drops"];
        const earliest = [...days].sort()[0]!;
        const since = Date.now() - new Date(earliest).getTime();
        return [
          `up ${humanizeUptime(since)} · ${stats.links} señales en ${stats.days} drops`,
          `primer despacho: ${earliest}`,
          "load average: 0.66, 0.42, 0.13",
        ];
      } catch {
        return ["uptime: no se pudo contactar con el nodo"];
      }
    },
  },
  {
    name: "scope",
    summary: "cambia la figura del osciloscopio (scope --help)",
    run: (args, ctx) => {
      const arg = args[0];
      if (!arg || arg === "--help" || arg === "-h") {
        return [
          "uso: scope <forma>",
          "  redibuja la traza del osciloscopio del raíl inferior.",
          `  formas: ${WAVES.join(", ")}`,
          "  ej: scope sine",
        ];
      }
      if (!WAVES.includes(arg as Waveform)) {
        return [`scope: forma desconocida: ${arg}`, "prueba 'scope --help'"];
      }
      ctx.fx.setWave(arg as Waveform);
      ctx.fx.ping();
      return [`scope: traza → ${arg}`];
    },
  },
  {
    name: "crt",
    summary: "enciende / apaga el tubo (crt on|off)",
    run: (args, ctx) => {
      const sub = args[0];
      if (sub === "on") {
        ctx.fx.setCrt(true);
        return ["crt: tubo encendido"];
      }
      if (sub === "off") {
        ctx.fx.setCrt(false);
        return ["crt: tubo apagado — 'crt on' o el botón ⏻ lo reviven"];
      }
      return ["uso: crt <on|off>"];
    },
  },
  {
    name: "clear",
    summary: "limpia la pantalla",
    run: (_args, ctx) => {
      ctx.clearScreen();
    },
  },
  {
    name: "soulkiller",
    summary: "··· no lo ejecutes ···",
    run: (_args, ctx) => {
      ctx.fx.soulkiller();
      return ["[SOULKILLER] enganchando construct… no cierres los ojos."];
    },
  },
];

/* ════════════════════════════════════════════════════════════════════════
 * 4. Runner — parsea y despacha.
 * ════════════════════════════════════════════════════════════════════════ */

async function runCommand(input: string, ctx: RunCtx): Promise<ShellLine[]> {
  const trimmed = input.trim();
  if (!trimmed) return [];
  const [name, ...args] = trimmed.split(/\s+/);
  const cmd = COMMANDS.find((c) => c.name === name);
  if (!cmd) {
    return [
      { kind: "err", text: `salmorejo: orden no encontrada: ${name}` },
      { kind: "out", text: "escribe 'help' para ver las órdenes" },
    ];
  }
  const out = await cmd.run(args, ctx);
  if (!out) return [];
  return out.map((text) => ({ kind: "out" as const, text }));
}

/* ════════════════════════════════════════════════════════════════════════
 * 5. MatrixRain — lluvia de glifos a pantalla completa (<canvas>).
 *    Mismo patrón que Oscilloscope: rAF + DPR + color leído del tema.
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
      // Estela: rectángulo translúcido que atenúa el frame anterior.
      ctx.fillStyle = "rgba(4, 7, 10, 0.16)";
      ctx.fillRect(0, 0, w, h);
      ctx.font = `${fontSize}px ${mono}`;
      for (let i = 0; i < cols; i += 1) {
        const ch = glyphs.charAt(Math.floor(Math.random() * glyphs.length));
        const row = drops[i] ?? 0;
        const x = i * fontSize;
        const y = row * fontSize;
        // Cabeza brillante + estela de fósforo.
        ctx.fillStyle = "#e8fff8";
        ctx.fillText(ch, x, y);
        ctx.fillStyle = accent;
        ctx.fillText(ch, x, y - fontSize);
        // Reinicia la columna al salir por abajo (al azar, para desincronizar).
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
 * 6. MikoshiTerminal — el overlay-shell (reutiliza <Overlay>).
 * ════════════════════════════════════════════════════════════════════════ */

const INTRO: ShellLine[] = [
  { kind: "sys", text: "mikoshi shell v2.077 — sesión efímera, sin red" },
  { kind: "sys", text: "escribe 'help' para las órdenes. ESC para salir." },
];

const PROMPT = "johnny@mikoshi.arasaka:~$";

function MikoshiTerminal({
  open,
  onClose,
  fx,
}: {
  open: boolean;
  onClose: () => void;
  fx: ShellEffects;
}) {
  const [lines, setLines] = useState<ShellLine[]>(INTRO);
  const [input, setInput] = useState("");
  const [history, setHistory] = useState<string[]>([]);
  const [histIdx, setHistIdx] = useState(-1);
  const scrollRef = useRef<HTMLDivElement>(null);

  // El runner toca el scrollback (clear) y el "mundo" (fx).
  const ctx = useMemo<RunCtx>(() => ({ fx, clearScreen: () => setLines([]) }), [fx]);

  // Auto-scroll al fondo cuando entran líneas nuevas.
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines, open]);

  const submit = useCallback(async () => {
    const raw = input;
    setInput("");
    setHistIdx(-1);
    setLines((l) => [...l, { kind: "in", text: raw }]);
    if (raw.trim()) setHistory((h) => [...h, raw]);
    const out = await runCommand(raw, ctx);
    if (out.length) setLines((l) => [...l, ...out]);
  }, [input, ctx]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void submit();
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

function lineClass(kind: ShellLine["kind"]): string {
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

/* ════════════════════════════════════════════════════════════════════════
 * 7. ShellProvider + useShell — orquesta los efectos y los expone por contexto.
 * ════════════════════════════════════════════════════════════════════════ */

/** Orden imperativa de encendido: ConsoleFrame "pulsa su botón" cuando cambia el
 *  token (así su estado interno sigue siendo la fuente de verdad y el botón ⏻
 *  manual sigue funcionando). */
export interface PowerCmd {
  on: boolean;
  token: number;
}

export interface ShellState {
  terminalOpen: boolean;
  openTerminal(): void;
  /** Si no es null, el footer fija esta figura/ping en el osciloscopio. */
  scopeOverride: { wave: Waveform; ping: number } | null;
  /** Lo consume ConsoleFrame para encender/apagar imperativamente. */
  powerCmd: PowerCmd | null;
  /** Lo consume BootGate: al cambiar el token re-arranca el boot con extraLines. */
  bootReplay: { token: number; extraLines: BootLine[] } | null;
  /** True mientras corre la lluvia Matrix de `soulkiller`. */
  matrixActive: boolean;
}

const NOOP: ShellState = {
  terminalOpen: false,
  openTerminal: () => {},
  scopeOverride: null,
  powerCmd: null,
  bootReplay: null,
  matrixActive: false,
};

const ShellContext = createContext<ShellState>(NOOP);

/** Hook de acceso. Sin Provider devuelve un estado inerte (no rompe en tests
 *  ni si un componente se monta aislado). */
export function useShell(): ShellState {
  return useContext(ShellContext);
}

const SILVERHAND_LINE: BootLine = {
  text: "SilverhandEneagram.service ......... ",
  status: "ok",
};

export function ShellProvider({ children }: { children: ComponentChildren }) {
  const reduced = useReducedMotion();
  const [terminalOpen, setTerminalOpen] = useState(false);
  const [scopeOverride, setScopeOverride] = useState<{ wave: Waveform; ping: number } | null>(null);
  const [powerCmd, setPowerCmd] = useState<PowerCmd | null>(null);
  const [bootReplay, setBootReplay] = useState<{ token: number; extraLines: BootLine[] } | null>(
    null,
  );
  const [matrixActive, setMatrixActive] = useState(false);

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

  const triggerReboot = useCallback(() => {
    bootTok.current += 1;
    setBootReplay({ token: bootTok.current, extraLines: [SILVERHAND_LINE] });
  }, []);

  const runSoulkiller = useCallback(() => {
    if (reduced) {
      // Sin drama: reinicia el boot con la línea nueva, sin Matrix ni apagado.
      triggerReboot();
      return;
    }
    // 1) deja leer el eco en el terminal, ciérralo y arranca Matrix + apagado.
    const t0 = window.setTimeout(() => {
      setTerminalOpen(false);
      setMatrixActive(true);
      pressPower(false);
    }, 700);
    // 2) a los ~2 s del apagado: corta la Matrix, enciende el tubo y re-arranca
    //    el boot con la línea SilverhandEneagram.
    const t1 = window.setTimeout(() => {
      setMatrixActive(false);
      pressPower(true);
      triggerReboot();
    }, 700 + 2000);
    timers.current.push(t0, t1);
  }, [reduced, pressPower, triggerReboot]);

  const fx = useMemo<ShellEffects>(
    () => ({
      setWave: (wave) => setScopeOverride((o) => ({ wave, ping: (o?.ping ?? 0) + 1 })),
      ping: () => setScopeOverride((o) => (o ? { ...o, ping: o.ping + 1 } : o)),
      setCrt: (on) => pressPower(on),
      soulkiller: runSoulkiller,
    }),
    [pressPower, runSoulkiller],
  );

  const openTerminal = useCallback(() => setTerminalOpen(true), []);
  const closeTerminal = useCallback(() => setTerminalOpen(false), []);

  const value = useMemo<ShellState>(
    () => ({ terminalOpen, openTerminal, scopeOverride, powerCmd, bootReplay, matrixActive }),
    [terminalOpen, openTerminal, scopeOverride, powerCmd, bootReplay, matrixActive],
  );

  return (
    <ShellContext.Provider value={value}>
      {children}
      <MatrixRain active={matrixActive} />
      <MikoshiTerminal open={terminalOpen} onClose={closeTerminal} fx={fx} />
    </ShellContext.Provider>
  );
}
