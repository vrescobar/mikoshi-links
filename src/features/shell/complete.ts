// complete.ts — autocompletado TAB de la consola, motor PURO (sin React, sin VFS
// concreto): dado el texto crudo del input y un entorno que sabe enumerar órdenes
// y listar/clasificar rutas, calcula el nuevo input y, si es ambiguo y no avanza,
// la lista de candidatos a mostrar. Estilo bash:
//   · 1 candidato      → completa la palabra (+ '/' si es dir, ' ' si no).
//   · varios con prefijo común mayor → extiende hasta ese prefijo común.
//   · varios sin avance → deja el input igual y devuelve la lista para imprimir.
//
// Completa la PRIMERA palabra de cada etapa (separada por `|`) como NOMBRE DE
// ORDEN; el resto como RUTA del VFS (la "web": /feed/<día>/<slug>.md, /etc/…, ~/…).
// Es la misma resolución de rutas que usa el kernel (resolvePath), así el TAB
// "ve" exactamente lo que verá el comando.

/** Lo que el motor necesita del mundo real (lo cablea osRuntime contra el VFS). */
export interface CompleteEnv {
  /** Nombres de órdenes y alias, para completar la primera palabra de una etapa. */
  commandNames: string[];
  /** Directorio de trabajo actual (para resolver rutas relativas). */
  cwd: string;
  /** Home del usuario, para expandir `~` / `~/...`. */
  home: string;
  /** Tipo de un path absoluto, o null si no existe. */
  stat(absPath: string): "dir" | "file" | null;
  /** Hijos (sólo nombres) de un directorio absoluto. */
  list(absPath: string): string[];
  /** Resolución de rutas idéntica a la del kernel (resolvePath de vfs.ts). */
  resolve(cwd: string, arg: string): string;
}

export interface Completion {
  /** Nuevo valor del input (igual al original si no hubo avance). */
  value: string;
  /** Candidatos a mostrar cuando es ambiguo y no hubo avance; vacío si no toca. */
  options: string[];
}

function longestCommonPrefix(items: string[]): string {
  if (!items.length) return "";
  let prefix = items[0] ?? "";
  for (const s of items) {
    let i = 0;
    while (i < prefix.length && i < s.length && prefix[i] === s[i]) i += 1;
    prefix = prefix.slice(0, i);
    if (!prefix) break;
  }
  return prefix;
}

function expandHome(p: string, home: string): string {
  if (p === "~") return home;
  if (p.startsWith("~/")) return `${home}${p.slice(1)}`;
  return p;
}

export function complete(input: string, env: CompleteEnv): Completion {
  // Palabra actual = lo que hay tras el último separador (espacio, tab o `|`).
  const wordStart =
    Math.max(input.lastIndexOf(" "), input.lastIndexOf("\t"), input.lastIndexOf("|")) + 1;
  const head = input.slice(0, wordStart);
  const word = input.slice(wordStart);

  // ¿Primera palabra de la etapa actual? (texto entre el último `|` y la palabra
  // está vacío ⇒ estamos tecleando el nombre de la orden).
  const stageHead = head.slice(head.lastIndexOf("|") + 1);
  const completingCommand = stageHead.trim() === "";

  if (completingCommand) {
    const matches = [...new Set(env.commandNames.filter((n) => n.startsWith(word)))].sort();
    if (!matches.length) return { value: input, options: [] };
    if (matches.length === 1) return { value: `${head}${matches[0]} `, options: [] };
    const lcp = longestCommonPrefix(matches);
    if (lcp.length > word.length) return { value: `${head}${lcp}`, options: [] };
    return { value: input, options: matches };
  }

  // ── Completado de RUTA ──
  // Preserva una comilla de apertura ("display \"feed/…) si la hay.
  let quote = "";
  let raw = word;
  if (raw[0] === '"' || raw[0] === "'") {
    quote = raw[0];
    raw = raw.slice(1);
  }
  const slash = raw.lastIndexOf("/");
  const dirPrefix = slash >= 0 ? raw.slice(0, slash + 1) : ""; // tal cual lo tecleó (~/, /etc/, feed/)
  const basePart = slash >= 0 ? raw.slice(slash + 1) : raw;

  const dirAbs = dirPrefix === "" ? env.cwd : env.resolve(env.cwd, expandHome(dirPrefix, env.home));
  if (env.stat(dirAbs) !== "dir") return { value: input, options: [] };

  const children = env.list(dirAbs).filter((c) => c.startsWith(basePart));
  if (!children.length) return { value: input, options: [] };

  const isDir = (name: string): boolean => env.stat(env.resolve(dirAbs, name)) === "dir";
  const decorate = (name: string): string => (isDir(name) ? `${name}/` : name);

  if (children.length === 1) {
    const name = children[0] ?? "";
    const suffix = isDir(name) ? "/" : `${quote ? quote : ""} `;
    return { value: `${head}${quote}${dirPrefix}${name}${suffix}`, options: [] };
  }

  const lcp = longestCommonPrefix(children);
  if (lcp.length > basePart.length) {
    return { value: `${head}${quote}${dirPrefix}${lcp}`, options: [] };
  }
  return { value: input, options: children.map(decorate).sort() };
}
