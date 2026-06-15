// BootGate — la secuencia de arranque tipo BIOS. Se muestra SIEMPRE la primera
// vez que se abre la web (flag en localStorage) y, después, sólo con una
// probabilidad aleatoria del 10%. Trae cifras reales de la BD (/api/stats) para
// el log. Se salta con clic, Esc o el botón "saltar"; al terminar se auto-cierra.
import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import { api, type Stats } from "../lib/api";
import { BootSequence, type BootLine } from "../components/fx/BootSequence";
import { useKeyboardShortcut } from "../lib/useKeyboardShortcut";
import { useShell } from "../features/shell/MikoshiShell";
import styles from "./BootGate.module.css";

const STORAGE_KEY = "nsp:booted";
const BANNER = "MIKOSHI BIOS - Booting Netfeed Salmorejo Perfecto (1986)";
const REPLAY_CHANCE = 0.1;

/** Log de arranque con las cifras reales de la base de datos. `extra` son líneas
 *  añadidas justo antes de "boot complete." (las inyecta el easter egg soulkiller). */
function buildLines(stats: Stats, extra: BootLine[] = []): BootLine[] {
  return [
    { text: "phosphor warmup ............... ", status: "ok" },
    { text: `Enlaces compartidos (${stats.links} msgs) ........ `, status: "ok" },
    { text: `índice de drops (${stats.days} días) ...... `, status: "ok" },
    { text: "media pipeline ................ ", status: "fail" },
    { text: "Presencia de Josueco .......... ", status: "fail", delay: 280 },
    { text: "Comunidad Gossip Mental ....... ", status: "ok" },
    ...extra,
    { text: "boot complete." },
  ];
}

export function BootGate() {
  // null = aún sin decidir; true/false = mostrar / no mostrar.
  const [show, setShow] = useState<boolean | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  // Líneas extra del reboot del easter egg (vacío = arranque normal).
  const [extraLines, setExtraLines] = useState<BootLine[]>([]);

  // El easter egg `soulkiller` re-arranca el boot con una línea nueva. Al
  // cambiar el token, forzamos mostrar la secuencia (refrescando cifras).
  const { bootReplay } = useShell();
  const lastReplayTok = useRef(0);
  useEffect(() => {
    if (!bootReplay || bootReplay.token === lastReplayTok.current) return;
    lastReplayTok.current = bootReplay.token;
    setExtraLines(bootReplay.extraLines);
    setStats(null);
    setShow(true);
  }, [bootReplay]);

  // Decide una sola vez: primera visita (siempre) o 10% en visitas posteriores.
  useEffect(() => {
    let booted = false;
    try {
      booted = localStorage.getItem(STORAGE_KEY) === "1";
    } catch {
      booted = false;
    }
    const firstVisit = !booted;
    const willShow = firstVisit || Math.random() < REPLAY_CHANCE;
    if (firstVisit) {
      try {
        localStorage.setItem(STORAGE_KEY, "1");
      } catch {
        /* almacenamiento no disponible: da igual, se mostrará igualmente */
      }
    }
    setShow(willShow);
  }, []);

  // Trae las cifras reales cuando vaya a mostrarse.
  useEffect(() => {
    if (show !== true) return;
    let alive = true;
    api
      .stats()
      .then((s) => alive && setStats(s))
      .catch(() => alive && setStats({ links: 0, days: 0 }));
    return () => {
      alive = false;
    };
  }, [show]);

  const dismiss = useCallback(() => setShow(false), []);
  useKeyboardShortcut("escape", () => setShow((s) => (s ? false : s)), { skipWhenTyping: false });

  if (show !== true) return null;

  const lines = stats ? buildLines(stats, extraLines) : null;

  return (
    <div class={styles.screen} role="dialog" aria-label="Secuencia de arranque" onClick={dismiss}>
      <div class={styles.inner}>
        {lines ? (
          <BootSequence
            banner={BANNER}
            lines={lines}
            speed={4}
            onDone={() => window.setTimeout(dismiss, 1100)}
          />
        ) : (
          <pre class={styles.warming}>{BANNER}</pre>
        )}
      </div>
      <button class={styles.skip} type="button" onClick={dismiss}>
        saltar ▸
      </button>
    </div>
  );
}
