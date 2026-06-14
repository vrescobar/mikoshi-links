// Overlay — modal genérico (lo usa la CommandPalette). Cierra con Escape y con
// clic en el backdrop (no en el panel). El foco entra al panel al abrir y se
// restaura al cerrar. role="dialog" + aria-modal. Entrada COLD BOOT: el backdrop
// hace fade, el panel se enciende (POWER-ON), la regla de cabecera carga (CHARGE).
//
// Portado de ~/projects/mikoshi-design/src/components/feedback/Overlay.tsx
// (React → Preact). Sin audio de apertura/cierre.
import type { ComponentChildren } from "preact";
import { useEffect, useRef } from "preact/hooks";
import { useKeyboardShortcut } from "../../lib/useKeyboardShortcut";
import styles from "./Overlay.module.css";

interface OverlayProps {
  title: string;
  open: boolean;
  onClose: () => void;
  children: ComponentChildren;
  /** ID para el nombre accesible; el panel pone aria-labelledby a esto. */
  labelId?: string;
}

export function Overlay({ title, open, onClose, children, labelId }: OverlayProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);
  const headingId = labelId ?? `overlay-${title.replace(/\s+/g, "-").toLowerCase()}`;

  useKeyboardShortcut(
    "escape",
    () => {
      if (open) onClose();
    },
    { skipWhenTyping: false },
  );

  useEffect(() => {
    if (!open) return;
    prevFocusRef.current = (document.activeElement as HTMLElement | null) ?? null;
    const panel = panelRef.current;
    if (panel) {
      const focusable = panel.querySelector<HTMLElement>("input, [tabindex], button, [href]");
      (focusable ?? panel).focus();
    }
    return () => {
      prevFocusRef.current?.focus?.();
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      class={styles.backdrop}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="presentation"
    >
      <div
        ref={panelRef}
        class={styles.panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        tabIndex={-1}
      >
        <div class={styles.header}>
          <span id={headingId}>{title}</span>
          <span>esc para cerrar</span>
        </div>
        <div class={styles.body}>{children}</div>
      </div>
    </div>
  );
}
