// Raíz de la SPA. De momento una única superficie: la portada NetFeed (feed
// diario). El grano analógico (NoiseOverlay) cubre toda la app.
import { NetFeed } from "../features/feed/NetFeed";
import { NoiseOverlay } from "../components/fx/NoiseOverlay";

export function App() {
  return (
    <>
      <NetFeed />
      <NoiseOverlay />
    </>
  );
}
