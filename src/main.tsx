// Punto de entrada de la SPA Preact.
import { render } from "preact";
import { App } from "./app/App";
import "./index.css";

const root = document.getElementById("root");
if (!root) throw new Error("#root no encontrado en index.html");
render(<App />, root);
