// Guardia de REGRESIÓN del boundary sagrado (ver CLAUDE.md): mikoshi-links es un
// servidor PASIVO. Sólo responde a peticiones; nunca inicia conexiones, nunca
// importa ni lee nada de mikoshi. La unidireccionalidad (mikoshi → mikoshi-links,
// jamás al revés) está garantizada por AUSENCIA: no hay código de salida de red.
//
// Este test la convierte en algo que el CI rompe si alguien introduce un `fetch`,
// un socket, un import de mikoshi o una referencia a su BD/endpoint. No prueba
// contacto real con mikoshi (no hay dirección ni credencial): prueba que NO PUEDE
// existir tal contacto, analizando estáticamente los fuentes de `server/`.
import { describe, it, expect } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

// server/tests → server/
const SERVER_DIR = join(import.meta.dir, "..");

/** Todos los .ts de server/ EXCEPTO los propios tests. */
function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (entry === "tests" || entry === "node_modules") continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...sourceFiles(full));
    else if (entry.endsWith(".ts")) out.push(full);
  }
  return out;
}

/** Quita comentarios para no analizar las menciones de "mikoshi" en la prosa. */
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, " ");
}

function rel(f: string): string {
  return f.slice(SERVER_DIR.length + 1);
}

const FILES = sourceFiles(SERVER_DIR);

// Primitivas de SALIDA de red. node:fs/path/crypto están permitidos (no son red);
// sólo se prohíben las que abren una conexión saliente.
const EGRESS_PATTERNS: Array<[string, RegExp]> = [
  ["fetch(", /\bfetch\s*\(/],
  ["Bun.connect", /\bBun\.connect\b/],
  ["new WebSocket", /\bnew\s+WebSocket\b/],
  ["XMLHttpRequest", /\bXMLHttpRequest\b/],
  ["import node:net/http/...", /from\s+["']node:(http|https|net|tls|dgram|dns)["']/],
  ["require('http'/...)", /require\(\s*["'](http|https|net|tls|dgram|dns)["']\s*\)/],
];

describe("boundary · cordura del escaneo", () => {
  it("encuentra los ficheros núcleo del server", () => {
    // Si un fallo de path dejara FILES vacío, los tests pasarían en vacío.
    expect(FILES.length).toBeGreaterThan(5);
    expect(FILES.some((f) => rel(f) === "index.ts")).toBe(true);
  });
});

describe("boundary · el server no tiene egress de red", () => {
  for (const file of FILES) {
    it(`${rel(file)} no usa primitivas de salida de red`, () => {
      const code = stripComments(readFileSync(file, "utf8"));
      for (const [name, re] of EGRESS_PATTERNS) {
        expect({ file: rel(file), forbidden: name, hit: re.test(code) }).toEqual({
          file: rel(file),
          forbidden: name,
          hit: false,
        });
      }
    });
  }
});

describe("boundary · el server no referencia a mikoshi", () => {
  for (const file of FILES) {
    it(`${rel(file)} no importa de mikoshi ni lee su BD/endpoint`, () => {
      const code = stripComments(readFileSync(file, "utf8"));

      // Ningún import/require apunta a mikoshi (sí se permite "mikoshi-links").
      const specifiers = [...code.matchAll(/(?:from\s+|require\(\s*)["']([^"']+)["']/g)].map(
        (m) => m[1]!.toLowerCase(),
      );
      for (const spec of specifiers) {
        const forbidden = spec.includes("mikoshi") && !spec.includes("mikoshi-links");
        expect({ file: rel(file), spec, forbidden }).toEqual({ file: rel(file), spec, forbidden: false });
      }

      // Ni la BD de mikoshi ni su host/puerto conocidos aparecen en el código.
      expect(code.includes("state.db")).toBe(false);
      expect(/\bjetson\b/i.test(code)).toBe(false);
      expect(code.includes(":7777")).toBe(false);
    });
  }
});
