// MiniEditor — el editor de `vi`/`nano`/`edit` (E6).
//
// vi modal en un móvil sería la muerte: esto es un editor sencillo y táctil —
// un <textarea> con el markdown sintético del artículo (frontmatter + resumen)
// y botones grandes Guardar/Cancelar. Guardar parchea el VFS EN MEMORIA (F5 lo
// restaura); cancelar descarta. Ctrl/Cmd+Enter guarda, Esc cancela.
// 🔒 Fat-client: jamás escribe al servidor; sólo muta RAM del navegador.
import { useEffect, useRef, useState } from "preact/hooks";
import type { EditTarget } from "./types";
import { Overlay } from "../../components/fx/Overlay";
import styles from "./MiniEditor.module.css";

export interface MiniEditorProps {
  /** Qué se edita (null = cerrado): un artículo o un fichero de texto. */
  target: EditTarget | null;
  read(target: EditTarget): string | null;
  save(target: EditTarget, content: string): void;
  onClose(): void;
}

/** Etiqueta legible del destino (para el título del overlay). */
function labelOf(target: EditTarget): string {
  return target.kind === "article"
    ? `${target.id.slice(0, 8)}…`
    : (target.path.split("/").filter(Boolean).pop() ?? target.path);
}

export function MiniEditor({ target, read, save, onClose }: MiniEditorProps) {
  const [text, setText] = useState("");
  const taRef = useRef<HTMLTextAreaElement>(null);

  // Al abrir, carga el contenido a editar.
  useEffect(() => {
    if (target == null) return;
    setText(read(target) ?? "");
    // foco diferido para no pelear con el montaje del overlay.
    const t = window.setTimeout(() => taRef.current?.focus(), 30);
    return () => window.clearTimeout(t);
  }, [target, read]);

  if (target == null) return null;

  const commit = () => {
    save(target, text);
    onClose();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      commit();
    }
    // Esc lo gestiona el Overlay (cerrar = cancelar).
  };

  return (
    <Overlay title={`edit ${labelOf(target)}`} open onClose={onClose} labelId="mikoshi-editor">
      <div class={styles.editor}>
        <p class={styles.hint}>
          editando en memoria — <strong>F5 descarta</strong>.{" "}
          <kbd>⌘/Ctrl+Enter</kbd> guarda · <kbd>Esc</kbd> cancela.
        </p>
        <textarea
          ref={taRef}
          class={styles.area}
          value={text}
          onInput={(e) => setText((e.target as HTMLTextAreaElement).value)}
          onKeyDown={onKeyDown}
          spellcheck={false}
          autocomplete="off"
          autocapitalize="off"
          aria-label="Editor de texto"
        />
        <div class={styles.actions}>
          <button type="button" class={styles.cancel} onClick={onClose}>
            cancelar
          </button>
          <button type="button" class={styles.save} onClick={commit}>
            :w guardar
          </button>
        </div>
      </div>
    </Overlay>
  );
}
