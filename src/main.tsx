// Punto de entrada de la SPA Preact.
import { render } from "preact";
import { App } from "./app/App";
import { bindAutoUnlock } from "./lib/bleep";
import "./index.css";

// Desbloquea el audio (bleeps) en el primer gesto del usuario.
bindAutoUnlock();

const root = document.getElementById("root");
if (!root) throw new Error("#root no encontrado en index.html");
render(<App />, root);
