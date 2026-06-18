// Tests del motor de autocompletado TAB (complete.ts). Usa un VFS de juguete con
// la misma forma que el real: árbol de directorios y resolución de rutas idéntica
// a resolvePath de vfs.ts.
import { describe, it, expect } from "bun:test";
import { complete, type CompleteEnv } from "./complete";
import { resolvePath } from "./vfs";

// Árbol de juguete: dirs → hijos; el resto son ficheros hoja.
const TREE: Record<string, string[]> = {
  "/": ["etc", "feed", "home"],
  "/etc": ["motd", "salmorejo.conf"],
  "/home": ["johnny"],
  "/home/johnny": ["README", "photos"],
  "/home/johnny/photos": ["img01.png", "img02.png"],
  "/feed": ["README", "2026-06-18", "2026-06-17", "all.md", "rss.xml"],
  "/feed/2026-06-18": ["rust-async.md", "rust-async.json", "preact-signals.md"],
};

function makeEnv(cwd = "/home/johnny"): CompleteEnv {
  const isDir = (p: string) => Object.prototype.hasOwnProperty.call(TREE, p);
  const fileExists = (p: string): boolean => {
    const slash = p.lastIndexOf("/");
    const parent = p.slice(0, slash) || "/";
    const base = p.slice(slash + 1);
    return (TREE[parent] ?? []).includes(base);
  };
  return {
    commandNames: ["help", "ls", "cd", "cat", "display", "rss", "rm", "search"],
    cwd,
    home: "/home/johnny",
    stat: (p) => (isDir(p) ? "dir" : fileExists(p) ? "file" : null),
    list: (p) => TREE[p] ?? [],
    resolve: resolvePath,
  };
}

describe("complete — nombres de orden (primera palabra)", () => {
  it("un único match completa y añade espacio", () => {
    expect(complete("disp", makeEnv()).value).toBe("display ");
  });

  it("varios matches sin avance devuelven la lista", () => {
    const r = complete("r", makeEnv()); // rss, rm
    expect(r.value).toBe("r");
    expect(r.options.sort()).toEqual(["rm", "rss"]);
  });

  it("varios matches con prefijo común extienden hasta el prefijo", () => {
    const env = makeEnv();
    env.commandNames = ["display", "disconnect"];
    const r = complete("dis", env);
    expect(r.value).toBe("dis"); // 'dis' ya es el prefijo común
    const r2 = complete("d", env);
    expect(r2.value).toBe("dis"); // extiende d → dis
  });

  it("sin matches deja el input igual", () => {
    expect(complete("zzz", makeEnv()).value).toBe("zzz");
  });

  it("completa la orden tras un pipe", () => {
    expect(complete("search rust | disp", makeEnv()).value).toBe("search rust | display ");
  });
});

describe("complete — rutas (argumentos)", () => {
  it("completa un fichero del cwd y añade espacio", () => {
    expect(complete("cat REA", makeEnv()).value).toBe("cat README ");
  });

  it("completa un directorio del cwd y añade barra", () => {
    expect(complete("cd pho", makeEnv()).value).toBe("cd photos/");
  });

  it("completa dentro de una ruta absoluta", () => {
    expect(complete("cat /etc/mo", makeEnv()).value).toBe("cat /etc/motd ");
  });

  it("desambigua por prefijo común en una ruta", () => {
    // /feed/2026-06-18/rust-async.{md,json} comparten 'rust-async.'
    const r = complete("display /feed/2026-06-18/rust", makeEnv());
    expect(r.value).toBe("display /feed/2026-06-18/rust-async.");
  });

  it("lista candidatos de un dir cuando hay varios sin avance", () => {
    const r = complete("ls /feed/2026-06-18/", makeEnv());
    expect(r.value).toBe("ls /feed/2026-06-18/");
    expect(r.options).toContain("preact-signals.md");
    expect(r.options).toContain("rust-async.md");
  });

  it("expande ~ al home", () => {
    expect(complete("cat ~/REA", makeEnv("/")).value).toBe("cat ~/README ");
  });

  it("añade '/' a subdirectorios al completar bajo ~", () => {
    expect(complete("cd ~/pho", makeEnv("/")).value).toBe("cd ~/photos/");
  });

  it("ruta inexistente no avanza", () => {
    expect(complete("cat /nope/x", makeEnv()).value).toBe("cat /nope/x");
  });

  it("respeta una comilla de apertura (y la cierra al completar un fichero)", () => {
    expect(complete('display "/etc/mo', makeEnv()).value).toBe('display "/etc/motd" ');
  });
});
