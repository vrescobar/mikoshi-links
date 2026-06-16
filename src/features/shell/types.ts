// types.ts — contratos compartidos del "OS" de NetFeed.
//
// La shell ES la web: cada interacción se traduce a una orden que corre por un
// pipeline. Las etapas se pasan un STREAM tipado (no texto); la orden `display`
// fija un VIEW INTENT que el viewport React renderiza. Aquí viven esos tipos,
// sin dependencias de UI (preact) salvo el tipo `Waveform` (sólo-tipo, se borra
// al compilar), para que el kernel sea testeable de forma aislada.
import type { LinkItem } from "../../lib/api";
import type { Waveform } from "../../components/fx/Oscilloscope";

/** Payload que viaja entre etapas del pipeline (stdin/stdout tipado). */
export type Stream =
  | { kind: "records"; links: LinkItem[] }
  | { kind: "record"; link: LinkItem }
  | { kind: "text"; lines: string[] };

/** Lo que el viewport pinta — lo fija la orden `display`. La orden carga SIEMPRE
 *  algo en el CRT: un día/feed → índice; un artículo → ficha; cualquier otro
 *  fichero → visor de texto genérico (con "volver al archivo" siempre a mano). */
export type ViewIntent =
  | { view: "index"; links: LinkItem[]; page: number; tag: string | null; query: string | null }
  | { view: "article"; link: LinkItem }
  | { view: "text"; path: string; lines: string[] }
  | { view: "image"; path: string; name: string; fragmentId: string }
  | { view: "signal-lost"; path: string };

/** Desafío de contraseña interactivo (`sudo`/`su`). En esta máquina NO hay
 *  contraseña válida: la consola enmascara la entrada y siempre acaba en fallo. */
export interface AuthChallenge {
  program: "sudo" | "su";
  /** Texto del prompt vivo mientras se teclea la contraseña. */
  prompt: string;
}

/** Qué edita el mini-editor (`vi`/`nano`/`edit`): un artículo del feed (markdown
 *  sintético → patch) o un fichero de texto del VFS (overlay estático en RAM). */
export type EditTarget =
  | { kind: "article"; id: string }
  | { kind: "file"; path: string };

/** Una línea del scrollback de la consola inferior. */
export interface ConsoleLine {
  kind: "in" | "out" | "err" | "sys";
  text: string;
  /** Prompt con el que se tecleó (sólo "in"): congela el cwd de ese momento. */
  prompt?: string;
}

/** Las acciones del "mundo real" que una orden puede disparar. Las implementa el
 *  ShellProvider; en tests se pasan stubs. Mantiene el kernel desacoplado de UI. */
export interface HostEffects {
  /** Figura del osciloscopio del raíl inferior (`scope`). */
  setWave(wave: Waveform): void;
  /** Latigazo del osciloscopio. */
  ping(): void;
  /** Enciende/apaga el tubo CRT (`crt on|off`). */
  setCrt(on: boolean): void;
  /** Re-arranca la máquina (boot). */
  reboot(): void;
  /** La secuencia dramática (Matrix → apagado → boot con línea nueva). */
  soulkiller(): void;
  /** Abre la URL original en otra pestaña (`open --external`). */
  openExternal(url: string): void;
  /** Copia texto al portapapeles (`link`). */
  copyToClipboard(text: string): boolean;
  /** Abre el mini-editor sobre un artículo o un fichero de texto editable. */
  openEditor(target: EditTarget): void;
  /** Cambia el color de acento del CRT en vivo (`theme`). null = restaura el de
   *  fábrica. Toca sólo CSS vars en RAM; F5 lo restaura. */
  setAccent(hex: string | null): void;
  /** Enciende/apaga los efectos visuales (`fx on|off` / botón superior). Es una
   *  preferencia de comodidad que persiste en localStorage (no dato del feed). */
  setFx(on: boolean): void;
}

/** Estado de sesión mutable que las órdenes leen/escriben (cwd, paginación, la
 *  vista actual). Es la "memoria" del proceso shell, toda en RAM del navegador. */
export interface Session {
  cwd: string;
  pageSize: number;
  /** Tag activo del índice (null = todo el archivo). */
  tag: string | null;
  /** Búsqueda difusa activa del índice (null = sin búsqueda). Eje propio: mutuamente
   *  excluyente con `tag` (buscar limpia el tag y viceversa). Refleja `?search=`. */
  query: string | null;
  /** Página 0-based del índice. */
  page: number;
  /** Registros tras el último `display` de índice (sobre los que pagina prev/next). */
  lastIndexRecords: LinkItem[];
  /** Historial de órdenes (lo alimenta la consola). */
  history: string[];
}

/** Contexto que recibe cada orden al ejecutarse. */
export interface CmdCtx {
  vfs: Vfs;
  fx: HostEffects;
  session: Session;
  /** Repinta el viewport (sink de `display`, `open`, `prev`/`next`…). */
  display(intent: ViewIntent): void;
  /** Escribe líneas a la consola inferior (stdout/stderr). */
  print(lines: string[]): void;
  /** Limpia el scrollback de la consola (`clear`). */
  clearScreen(): void;
  /** Inicia un desafío de contraseña interactivo (`sudo`/`su`). En esta máquina
   *  no hay contraseña válida: la consola enmascara la entrada y SIEMPRE falla. */
  requestAuth(challenge: AuthChallenge): void;
}

/** Una orden = una función JS que opera sobre el VFS / la sesión / los efectos. */
export interface Command {
  name: string;
  aliases?: string[];
  summary: string;
  /** Texto largo para `man <orden>` / `<orden> --help`. */
  help?: string[];
  run(args: string[], stdin: Stream | null, ctx: CmdCtx): Stream | void | Promise<Stream | void>;
}

/** Filesystem virtual: lectura del corpus + mutación EN MEMORIA (rm/patch).
 *  Reconstruido en cada arranque desde la REST API; F5 lo devuelve prístino. */
export interface Vfs {
  /** Lista un directorio (nombres de hijos). */
  list(path: string): string[];
  /** Lee un fichero → líneas, o null si no existe. */
  read(path: string): string[] | null;
  exists(path: string): boolean;
  stat(path: string): { type: "file" | "dir"; size: number } | null;
  /** Árbol recursivo desde `path` (def. raíz). */
  tree(path?: string): string[];
  /** Corpus vivo (overlay aplicado: sin borrados, con parches). */
  records(): LinkItem[];
  /** Busca registros por nombre/dominio/tag. */
  find(opts: { name?: string; tag?: string }): LinkItem[];
  /** Resuelve un id crudo, un slug PELADO (sin barras) o un prefijo de uuid → id.
   *  NO resuelve rutas: para rutas usa `idAtPath`. Devuelve null si no casa. */
  resolveId(idOrSlug: string): string | null;
  /** Id del artículo en una ruta absoluta EXACTA (estricto), o null. NO usa slug
   *  suelto. Soporta también la forma feed-relativa "<día>/<slug>.md" del ?display=. */
  idAtPath(absPath: string): string | null;
  /** Ruta canónica del VFS para un id: /feed/<día>/<slug>.md, o null. */
  pathOf(id: string): string | null;
  /** Si la ruta es una foto de ~/photos, su descriptor {id,name,bytes}; si no, null. */
  imageAt(absPath: string): { id: string; name: string; bytes: number } | null;
  /** ¿Es un fichero de TEXTO editable (overlay estático en RAM)? Los generados
   *  (/feed/README, all.md, rss.xml) y las fotos NO lo son. Los artículos van por
   *  su propio camino (patch). */
  isEditable(absPath: string): boolean;
  /** Escribe el contenido de un fichero de texto editable en el overlay (RAM).
   *  Devuelve false si la ruta no es editable. F5 lo restaura. */
  writeText(absPath: string, content: string): boolean;
  /** Un registro por id (overlay aplicado), o null. */
  get(id: string): LinkItem | null;
  /** Marca un registro como borrado (en memoria). */
  rm(id: string): boolean;
  /** Parchea campos de un registro (en memoria). */
  patch(id: string, fields: Partial<LinkItem>): boolean;
  /** Markdown sintético de un artículo (frontmatter + summary) para el editor. */
  toMarkdown(id: string): string | null;
  /** Parsea markdown sintético de vuelta a campos parcheables. */
  fromMarkdown(md: string): Partial<LinkItem>;
  /** Descarta todas las mutaciones (vuelve al corpus prístino). */
  reset(): void;
}
