// Regresión de seguridad (F3): sanitizeArg evita que un valor de la URL inyecte
// etapas/comillas cuando osRuntime lo interpola en una línea de órdenes que el
// kernel re-tokeniza. Importamos también el lexer para PROBAR que, tras sanear,
// el valor no puede romper una orden `display "<valor>"`.
import { describe, it, expect } from "bun:test";
import { sanitizeArg } from "./urlState";
import { parsePipeline } from "../features/shell/kernel";

describe("sanitizeArg — propiedades", () => {
  it("elimina los metacaracteres del lexer", () => {
    const out = sanitizeArg('a"b\'c|d`e\\f');
    expect(out).not.toContain('"');
    expect(out).not.toContain("'");
    expect(out).not.toContain("|");
    expect(out).not.toContain("`");
    expect(out).not.toContain("\\");
    expect(out).toBe("abcdef");
  });

  it("elimina caracteres de control (saltos de línea, tabs, DEL)", () => {
    expect(sanitizeArg("línea1\nlínea2\tfin")).toBe("línea1línea2fin");
  });

  it("conserva rutas, espacios y texto normal", () => {
    expect(sanitizeArg("/feed/2026-06-18/rust-async.md")).toBe("/feed/2026-06-18/rust-async.md");
    expect(sanitizeArg("  busca esto  ")).toBe("busca esto");
  });

  it("tras sanear, NO se puede inyectar una etapa extra en el kernel", () => {
    // Carga útil clásica: cerrar la comilla y añadir `| links http://evil`.
    const payload = 'x" | links http://evil.com';
    const safe = sanitizeArg(payload);
    // osRuntime hace: display "<safe>"  → re-lexado por el kernel.
    const stages = parsePipeline(`display "${safe}"`);
    expect(stages.length).toBe(1); // una sola etapa: NO hay `| links`
    expect(stages[0]?.name).toBe("display");
    // El nombre `links` no aparece como orden inyectada en ninguna etapa.
    expect(stages.some((s) => s.name === "links")).toBe(false);
  });

  it("una carga útil con --tag tampoco abre etapas", () => {
    const safe = sanitizeArg('rust" | reboot');
    const stages = parsePipeline(`filter --tag "${safe}"`);
    expect(stages.length).toBe(1);
    expect(stages.some((s) => s.name === "reboot")).toBe(false);
  });
});
