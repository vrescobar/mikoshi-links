// useKeyboardShortcut — escucha un combo y dispara el handler. Acepta una tecla
// suelta ("Escape", "/") o un combo "mod+k" (mod = Cmd en macOS, Ctrl en el
// resto). Portado de ~/projects/mikoshi-design/src/hooks/useKeyboardShortcut.ts
// (React → Preact); sólo la variante de combo único.
import { useEffect } from "preact/hooks";

export type ShortcutHandler = (e: KeyboardEvent) => void;

interface ShortcutOptions {
  /** Si true, ignora el atajo cuando el usuario teclea en un input/textarea. */
  skipWhenTyping?: boolean;
}

export function useKeyboardShortcut(
  combo: string,
  handler: ShortcutHandler,
  opts: ShortcutOptions = { skipWhenTyping: true },
): void {
  const skipWhenTyping = opts.skipWhenTyping;
  useEffect(() => {
    const parts = combo.toLowerCase().split("+");
    const targetKey = parts[parts.length - 1] ?? "";
    const needMod = parts.includes("mod");
    const needShift = parts.includes("shift");
    const needAlt = parts.includes("alt");

    function listener(e: KeyboardEvent) {
      if (skipWhenTyping && isTypingTarget(e.target)) return;
      const isMod = e.metaKey || e.ctrlKey;
      if (needMod !== isMod) return;
      if (needShift !== e.shiftKey) return;
      if (needAlt !== e.altKey) return;
      if (e.key.toLowerCase() !== targetKey) return;
      handler(e);
    }
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, [combo, handler, skipWhenTyping]);
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (target.isContentEditable) return true;
  return false;
}
