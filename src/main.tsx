// Punto de entrada de la SPA Preact.
import { render } from "preact";
import { App } from "./app/App";
import { bindAutoUnlock } from "./lib/bleep";
import "./index.css";

// Desbloquea el audio (bleeps) en el primer gesto del usuario.
bindAutoUnlock();

// iOS Safari ignora `user-scalable=no`: el pinch-zoom llega como eventos `gesture*`.
// Los cancelamos para que la web no se pueda redimensionar en móvil (es un
// "monitor" de tamaño fijo). El double-tap-zoom lo cubre `touch-action` en CSS.
for (const evt of ["gesturestart", "gesturechange", "gestureend"]) {
  document.addEventListener(evt, (e) => e.preventDefault(), { passive: false });
}

const root = document.getElementById("root");
if (!root) throw new Error("#root no encontrado en index.html");
render(<App />, root);
