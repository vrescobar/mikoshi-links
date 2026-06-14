// Raíz de la SPA. De momento una única superficie: la portada NetFeed (feed
// diario), embebida en el chasis CRT (ConsoleFrame). La banda con padding deja
// respirar el bisel de neón sin pegarlo a los bordes del viewport. El grano
// analógico (NoiseOverlay) cubre toda la app, incluida la banda.
import { NetFeed } from "../features/feed/NetFeed";
import { NoiseOverlay } from "../components/fx/NoiseOverlay";
import { BootGate } from "./BootGate";
import styles from "./App.module.css";

export function App() {
  return (
    <>
      <div class={styles.page}>
        <NetFeed />
      </div>
      <NoiseOverlay />
      <BootGate />
    </>
  );
}
