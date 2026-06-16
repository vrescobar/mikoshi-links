// Preferencia de usuario: ¿efectos visuales encendidos? Es un toggle de COMODIDAD
// (glitch, scanlines en movimiento, glow neón, animaciones de boot/Matrix). NO es
// dato del feed ni overlay del VFS — por eso SÍ persiste en localStorage (una
// preferencia de accesibilidad/legibilidad que sobrevive a F5), a diferencia de
// `rm`/`vi`/`patch`, que son RAM-only. Se refleja como `data-fx` en <html>:
//   data-fx="off" → el CSS aplana animaciones + glow, y `useReducedMotion`
//   devuelve true (degrada Matrix/glitch/flicker como prefers-reduced-motion).
import { useEffect, useState } from "preact/hooks";

const KEY = "mks-fx";
type Listener = (on: boolean) => void;
const listeners = new Set<Listener>();

function read(): boolean {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
}

function apply(on: boolean): void {
  if (typeof document !== "undefined") {
    document.documentElement.dataset.fx = on ? "on" : "off";
  }
}

let enabled = read();
apply(enabled); // refleja el estado inicial al cargar el módulo

export function getFxEnabled(): boolean {
  return enabled;
}

export function setFxEnabled(on: boolean): void {
  enabled = on;
  try {
    localStorage.setItem(KEY, on ? "on" : "off");
  } catch {
    /* almacenamiento no disponible: el toggle vale sólo esta sesión */
  }
  apply(on);
  for (const l of listeners) l(on);
}

/** Subscríbete a los cambios. Devuelve la función para desuscribir. */
export function subscribeFx(l: Listener): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

/** Hook reactivo: re-renderiza cuando cambia la preferencia. */
export function useFxEnabled(): boolean {
  const [on, setOn] = useState(getFxEnabled);
  useEffect(() => subscribeFx(setOn), []);
  return on;
}
