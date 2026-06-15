// Raíz de la SPA. De momento una única superficie: la portada NetFeed (feed
// diario), embebida en el chasis CRT (ConsoleFrame). La banda con padding deja
// respirar el bisel de neón sin pegarlo a los bordes del viewport. El grano
// analógico (NoiseOverlay) cubre toda la app, incluida la banda.
import { NetFeed } from "../features/feed/NetFeed";
import { NoiseOverlay } from "../components/fx/NoiseOverlay";
import { ShellProvider } from "../features/shell/MikoshiShell";
import styles from "./App.module.css";

export function App() {
  // ShellProvider envuelve TODO: posee el "OS" (runtime + VFS + Matrix) y orquesta
  // los efectos que consumen ConsoleFrame (power) y la Máquina (boot dentro del
  // tubo). El boot ya NO es un overlay a viewport: vive dentro del CRT (NetFeed).
  return (
    <ShellProvider>
      <div class={styles.page}>
        <NetFeed />
      </div>
      {/* Scanlines CRT a pantalla COMPLETA (toda la web, no sólo el tubo). */}
      <div class={styles.crtLines} aria-hidden="true" />
      <NoiseOverlay />
    </ShellProvider>
  );
}
