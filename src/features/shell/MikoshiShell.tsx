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
import type { ConsoleLine, EditTarget, HostEffects, ViewIntent } from "./types";
import type { LinkItem, Tag } from "../../lib/api";
import { useOsRuntime } from "./osRuntime";
import { setFxEnabled } from "../../lib/fxPrefs";
import { THEME_PALETTE } from "./commands";
import { MiniEditor } from "./MiniEditor";
import { SoulConfirm, SoulkillerDecay } from "./Soulkiller";

/** Copia de respaldo para contextos NO seguros (http en una IP de LAN, p. ej.
 *  http://192.168.x.x:5173): ahí `navigator.clipboard` es undefined, así que se
 *  usa un <textarea> efímero + execCommand('copy'). Debe correr dentro del gesto
 *  de usuario (el click que despacha `link … | xclip`), por eso es síncrono. */
function legacyCopy(text: string): boolean {
  if (typeof document === "undefined") return false;
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.top = "-9999px";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    const sel = document.getSelection();
    const prevRange = sel && sel.rangeCount > 0 ? sel.getRangeAt(0) : null;
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    // Restaura la selección que tuviera el usuario.
    if (prevRange && sel) {
      sel.removeAllRanges();
      sel.addRange(prevRange);
    }
    return ok;
  } catch {
    return false;
  }
}

/** #rrggbb → [r,g,b], o null si no es un hex válido. */
function hexToRgb(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m || !m[1]) return null;
  const n = Number.parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// Vars de la familia accent y su alfa (espejo de theme.tokens.css). `theme` las
// reescribe en :root para retematizar en vivo; reset las quita (vuelve al tema).
const ACCENT_ALPHAS: Array<[string, number | null]> = [
  ["--mks-accent", null],
  ["--mks-accent-tint", 0.06],
  ["--mks-accent-tint-2", 0.1],
  ["--mks-accent-soft", 0.14],
  ["--mks-accent-strong", 0.22],
  ["--mks-accent-line", 0.3],
  ["--mks-accent-glow", 0.6],
];

/** Aplica (o quita, si hex=null) el color de acento en :root, derivando toda la
 *  familia --mks-accent-* del hex. Sólo CSS vars en RAM; F5 restaura. */
function applyAccent(hex: string | null): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (!hex) {
    for (const [v] of ACCENT_ALPHAS) root.style.removeProperty(v);
    return;
  }
  const rgb = hexToRgb(hex);
  if (!rgb) return;
  const [r, g, b] = rgb;
  for (const [v, a] of ACCENT_ALPHAS) {
    root.style.setProperty(v, a === null ? hex : `rgba(${r}, ${g}, ${b}, ${a})`);
  }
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
  // ── efectos visibles por el footer / chasis / boot ──
  scopeOverride: { wave: Waveform; ping: number } | null;
  powerCmd: PowerCmd | null;
  bootReplay: { token: number; extraLines: BootLine[] } | null;
  // ── runtime del OS ──
  /** Ejecuta una línea de órdenes (lo usan los botones de NetFeed y el terminal). */
  dispatch(input: string, opts?: { echo?: boolean }): void;
  /** La vista actual fijada por `display`. */
  viewIntent: ViewIntent | null;
  consoleLines: ConsoleLine[];
  /** Prompt vivo del desafío de contraseña (`sudo`/`su`), o null si no hay. */
  authPrompt: string | null;
  /** Entrega un intento de contraseña al desafío activo (siempre falla). */
  submitAuth(value: string): void;
  clearConsole(): void;
  /** Autocompletado TAB de la consola (devuelve el nuevo input; imprime candidatos). */
  complete(input: string): string;
  /** Directorio de trabajo actual (para el prompt). */
  cwd: string;
  osReady: boolean;
  osError: string | null;
  corpus: LinkItem[];
  tags: Tag[];
  /** Nonce que sube en cada cambio de vista/VFS. */
  rev: number;
}

const NOOP: ShellState = {
  scopeOverride: null,
  powerCmd: null,
  bootReplay: null,
  dispatch: () => {},
  viewIntent: null,
  consoleLines: [],
  authPrompt: null,
  submitAuth: () => {},
  clearConsole: () => {},
  complete: (input) => input,
  cwd: "/home/johnny",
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

/* ════════════════════════════════════════════════════════════════════════
 * ShellProvider — orquesta efectos + runtime y lo expone por contexto.
 * ════════════════════════════════════════════════════════════════════════ */

export function ShellProvider({ children }: { children: ComponentChildren }) {
  const [scopeOverride, setScopeOverride] = useState<{ wave: Waveform; ping: number } | null>(null);
  const [powerCmd, setPowerCmd] = useState<PowerCmd | null>(null);
  const [bootReplay, setBootReplay] = useState<{ token: number; extraLines: BootLine[] } | null>(
    null,
  );
  // Soulkiller: primero el diálogo de confirmación; sólo si el usuario confirma
  // arranca el colapso terminal (irreversible hasta F5).
  const [soulConfirmOpen, setSoulConfirmOpen] = useState(false);
  const [soulkillerActive, setSoulkillerActive] = useState(false);
  // Editor (E6): qué se edita (artículo o fichero de texto), o null.
  const [editorTarget, setEditorTarget] = useState<EditTarget | null>(null);
  const closeEditor = useCallback(() => setEditorTarget(null), []);

  const powerTok = useRef(0);
  const bootTok = useRef(0);

  const pressPower = useCallback((on: boolean) => {
    powerTok.current += 1;
    setPowerCmd({ on, token: powerTok.current });
  }, []);

  const triggerReboot = useCallback((extra: BootLine[] = []) => {
    bootTok.current += 1;
    setBootReplay({ token: bootTok.current, extraLines: extra });
  }, []);

  // `soulkiller` (orden/efecto) ya no actúa de inmediato: abre el confirm.
  const openSoulkiller = useCallback(() => setSoulConfirmOpen(true), []);
  const cancelSoulkiller = useCallback(() => setSoulConfirmOpen(false), []);
  const confirmSoulkiller = useCallback(() => {
    setSoulConfirmOpen(false);
    setSoulkillerActive(true); // punto de no retorno: sólo F5 lo revierte
  }, []);

  // Los "puentes al hardware" que el kernel invoca por ctx.fx.
  const hostFx = useMemo<HostEffects>(
    () => ({
      setWave: (wave) => setScopeOverride((o) => ({ wave, ping: (o?.ping ?? 0) + 1 })),
      ping: () => setScopeOverride((o) => (o ? { ...o, ping: o.ping + 1 } : o)),
      setCrt: (on) => pressPower(on),
      reboot: () => triggerReboot(),
      soulkiller: openSoulkiller,
      openExternal: (url) => {
        // Sólo http(s): nunca abrir esquemas activos (javascript:/data:/file:),
        // aunque un enlace envenenado los traiga desde la BD. Defensa en profundidad.
        if (!/^https?:\/\//i.test(url)) return;
        try {
          window.open(url, "_blank", "noopener,noreferrer");
        } catch {
          /* popups bloqueados: nada que hacer */
        }
      },
      copyToClipboard: (text) => {
        // La API moderna SÓLO existe en contexto seguro (https o localhost). En
        // http sobre una IP de LAN `navigator.clipboard` es undefined: ahí cae al
        // respaldo execCommand. Si la API moderna falla async, también reintenta.
        if (typeof navigator !== "undefined" && navigator.clipboard && window.isSecureContext) {
          try {
            void navigator.clipboard.writeText(text).catch(() => legacyCopy(text));
            return true;
          } catch {
            return legacyCopy(text);
          }
        }
        return legacyCopy(text);
      },
      openEditor: (target) => setEditorTarget(target),
      setAccent: (hex) => applyAccent(hex),
      setFx: (on) => setFxEnabled(on),
    }),
    [pressPower, triggerReboot, openSoulkiller],
  );

  // Accent aleatorio en cada carga: la máquina "arranca" con un color distinto de
  // la paleta `theme`. Sólo CSS vars en RAM; `theme reset`/F5 vuelven al de fábrica.
  useEffect(() => {
    const hex = THEME_PALETTE[Math.floor(Math.random() * THEME_PALETTE.length)];
    if (hex) applyAccent(hex);
  }, []);

  const os = useOsRuntime(hostFx);

  const value = useMemo<ShellState>(
    () => ({
      scopeOverride,
      powerCmd,
      bootReplay,
      dispatch: (input, opts) => void os.dispatch(input, opts),
      viewIntent: os.viewIntent,
      consoleLines: os.consoleLines,
      authPrompt: os.authPrompt,
      submitAuth: os.submitAuth,
      clearConsole: os.clearConsole,
      complete: os.complete,
      cwd: os.cwd,
      osReady: os.ready,
      osError: os.error,
      corpus: os.corpus,
      tags: os.tags,
      rev: os.rev,
    }),
    [scopeOverride, powerCmd, bootReplay, os],
  );

  return (
    <ShellContext.Provider value={value}>
      {children}
      <SoulConfirm open={soulConfirmOpen} onConfirm={confirmSoulkiller} onCancel={cancelSoulkiller} />
      {soulkillerActive && <SoulkillerDecay />}
      <MiniEditor target={editorTarget} read={os.readDoc} save={os.saveDoc} onClose={closeEditor} />
    </ShellContext.Provider>
  );
}
