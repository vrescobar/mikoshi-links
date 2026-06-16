// BootScreen — la secuencia de arranque BIOS, ahora DENTRO del tubo CRT.
//
// Antes era un overlay a viewport completo (BootGate); ahora es una capa absoluta
// dentro del ConsoleFrame: el CRT es el monitor de una sola máquina y el arranque
// sucede en su pantalla. Las cifras son reales (corpus del runtime). `extraLines`
// las inyecta el reboot/soulkiller (p. ej. SilverhandEneagram.service). Se salta
// con clic/Esc; al terminar (o saltar) llama onDone. Honra reduced-motion.
import { useEffect } from "preact/hooks";
import { BootSequence, type BootLine } from "../../components/fx/BootSequence";
import { useShell } from "./MikoshiShell";
import styles from "./BootScreen.module.css";

const BANNER = "MIKOSHI BIOS - Booting Netfeed Salmorejo Perfecto (1986)";

function buildLines(links: number, days: number, extra: BootLine[]): BootLine[] {
  return [
    { text: "phosphor warmup ............... ", status: "ok" },
    { text: `montando /feed (${links} nodos) ..... `, status: "ok" },
    { text: `índice de drops (${days} días) ...... `, status: "ok" },
    { text: "shell /bin/salmorejo .......... ", status: "ok" },
    { text: "Cargando virtual filesystem ... ", status: "ok" },
    { text: "Cargar engrama ................ ", status: "fail", delay: 280 },
    { text: "Memorias del engrama .......... ", status: "warn" },
    { text: "Comunidad Gossip Mental ....... ", status: "ok" },
    ...extra,
    { text: "boot complete." },
  ];
}

export function BootScreen({ extraLines, onDone }: { extraLines: BootLine[]; onDone: () => void }) {
  const { corpus, osReady } = useShell();

  // Permite saltar con Esc (además del clic en la capa).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onDone();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onDone]);

  const days = new Set(corpus.map((l) => l.day)).size;
  const lines = osReady ? buildLines(corpus.length, days, extraLines) : null;

  return (
    <div class={styles.boot} role="dialog" aria-label="Secuencia de arranque" onClick={onDone}>
      <div class={styles.inner}>
        {lines ? (
          <BootSequence
            banner={BANNER}
            lines={lines}
            speed={4}
            onDone={() => window.setTimeout(onDone, 900)}
          />
        ) : (
          <pre class={styles.warming}>{BANNER}</pre>
        )}
      </div>
      <button
        class={styles.skip}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onDone();
        }}
      >
        saltar ▸
      </button>
    </div>
  );
}
