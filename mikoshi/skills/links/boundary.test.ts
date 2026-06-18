// Guardia de REGRESIÓN del boundary para el SKILL (complementa server/tests/boundary.test.ts,
// que sólo escanea server/). El skill `links` es el ÚNICO código que cruza el
// boundary: vive en este repo, mikoshi lo importa por ext-install y habla con la
// API admin de mikoshi-links. Su egress debe quedar acotado:
//   - sólo hace fetch a la base URL que inyecta mikoshi (MIKOSHI_LINKS_API_URL) +
//     rutas literales; nunca a un host extraño hard-codeado;
//   - no importa NADA de mikoshi ni lee su BD/host/puerto;
//   - no abre subprocesos ni toca el filesystem.
// Lo prueba por AUSENCIA, analizando estáticamente los fuentes del skill — así el
// CI rompe si una edición futura introduce un destino o una capacidad nueva.
import { describe, it, expect } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const SKILL_DIR = import.meta.dir;

/** Fuentes .ts del skill EXCEPTO los tests. */
const FILES = readdirSync(SKILL_DIR)
  .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
  .map((f) => join(SKILL_DIR, f));

function stripComments(src: string): string {
  // Quita bloques /* */ y comentarios de línea //, pero SIN tragarse el "//" de
  // una URL: en "http://x" el "//" va precedido de ":", que excluimos. Si usáramos
  // /\/\/[^\n]*/ borraríamos la URL entera y el escáner de egress no vería nada
  // (false-pass: una regresión `fetch("https://evil")` pasaría inadvertida).
  return src.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:])\/\/.*$/gm, "$1");
}
function rel(f: string): string {
  return f.slice(SKILL_DIR.length + 1);
}

// La única base URL literal permitida es el default de desarrollo. En producción
// la base la fija el secreto MIKOSHI_LINKS_API_URL (no hay literal de prod aquí).
const ALLOWED_URL_LITERALS = new Set(["http://127.0.0.1:7100"]);

describe("boundary · cordura del escaneo", () => {
  it("encuentra los fuentes del skill", () => {
    expect(FILES.length).toBeGreaterThan(1);
    expect(FILES.some((f) => rel(f) === "lib.ts")).toBe(true);
    expect(FILES.some((f) => rel(f) === "run.ts")).toBe(true);
  });
});

describe("boundary · el skill no importa de mikoshi ni lee su estado", () => {
  for (const file of FILES) {
    it(`${rel(file)} no referencia internals de mikoshi`, () => {
      const code = stripComments(readFileSync(file, "utf8"));

      // Imports: sólo relativos (./lib) o bun/node permitidos; nada que apunte a
      // mikoshi (sí se permite "mikoshi-links").
      const specs = [...code.matchAll(/(?:from\s+|require\(\s*)["']([^"']+)["']/g)].map((m) =>
        m[1]!.toLowerCase(),
      );
      for (const spec of specs) {
        const forbidden = spec.includes("mikoshi") && !spec.includes("mikoshi-links");
        expect({ file: rel(file), spec, forbidden }).toEqual({ file: rel(file), spec, forbidden: false });
      }

      // Ni la BD ni el host/puerto de mikoshi aparecen.
      expect(code.includes("state.db")).toBe(false);
      expect(/\bjetson\b/i.test(code)).toBe(false);
      expect(code.includes(":7777")).toBe(false);
    });
  }
});

describe("boundary · el egress del skill está acotado", () => {
  for (const file of FILES) {
    it(`${rel(file)} no hace egress a hosts extraños ni abre capacidades`, () => {
      const code = stripComments(readFileSync(file, "utf8"));

      // Toda URL http(s) literal debe ser el default de localhost; cualquier otro
      // host hard-codeado sería un destino de egress no declarado.
      const urls = [...code.matchAll(/https?:\/\/[^\s"'`)]+/gi)].map((m) => m[0]);
      for (const url of urls) {
        expect({ file: rel(file), url, allowed: ALLOWED_URL_LITERALS.has(url) }).toEqual({
          file: rel(file),
          url,
          allowed: true,
        });
      }

      // El skill es un cliente HTTP puro: no abre subprocesos ni toca el filesystem
      // (eso ampliaría su superficie más allá del fetch a la API declarada).
      const FORBIDDEN: Array<[string, RegExp]> = [
        ["Bun.spawn", /\bBun\.spawn\b/],
        ["child_process", /["'](?:node:)?child_process["']/],
        ["node:fs", /["']node:fs["']/],
        ["Bun.connect", /\bBun\.connect\b/],
        ["new WebSocket", /\bnew\s+WebSocket\b/],
      ];
      for (const [name, re] of FORBIDDEN) {
        expect({ file: rel(file), forbidden: name, hit: re.test(code) }).toEqual({
          file: rel(file),
          forbidden: name,
          hit: false,
        });
      }
    });
  }
});
