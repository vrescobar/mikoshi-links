// commands.ts — el registro de órdenes: cada una es una función JS que opera
// sobre el VFS, la sesión o los efectos del host. Añadir una orden = añadir una
// entrada aquí (la gracia del motor propio). Sin estado global: todo via ctx.
//
// Convención: las órdenes de DATOS (article-index, filter, grep, find, cat…)
// devuelven un Stream para encadenar con `| display`. Las órdenes de NAVEGACIÓN
// y ACCIÓN (open, next, prev, back, unfilter, rm…) repintan el viewport ellas
// mismas (llaman ctx.display) y no necesitan tubería.
import type { Command, CmdCtx, Stream } from "./types";
import type { LinkItem } from "../../lib/api";
import type { Waveform } from "../../components/fx/Oscilloscope";
import { parseArgs } from "./kernel";
import { resolvePath } from "./vfs";
import { makeFuse, fuzzySearch } from "../../lib/fuzzy";
import { linkPermalink } from "../../lib/urlState";

const WAVES: Waveform[] = ["composite", "sine", "square", "sawtooth", "triangle", "pulse"];

/** Paleta de acentos del comando `theme` (nombre → hex). `reset` vuelve al tema. */
const THEMES: Record<string, string> = {
  cyan: "#22d3ee",
  teal: "#5eead4", // el de fábrica
  green: "#22c55e",
  neon: "#b6ff3a", // lima neón
  red: "#ff4d5e",
  ambar: "#ffb000",
  amber: "#ffb000",
};

/** Acentos DISTINTOS de la paleta `theme` (sin alias duplicados). Lo usa el
 *  accent aleatorio de cada carga de página (un color diferente al arrancar). */
export const THEME_PALETTE: string[] = Array.from(new Set(Object.values(THEMES)));

/** Días/horas legibles desde milisegundos. */
export function humanizeUptime(ms: number): string {
  const totalMin = Math.max(0, Math.floor(ms / 60000));
  const days = Math.floor(totalMin / 1440);
  const hours = Math.floor((totalMin % 1440) / 60);
  if (days > 0) return `${days} día${days === 1 ? "" : "s"}, ${hours} h`;
  const mins = totalMin % 60;
  return `${hours} h, ${mins} min`;
}

/** Registros del índice activo (aplica el tag de sesión sobre el corpus vivo). */
function activeRecords(ctx: CmdCtx): LinkItem[] {
  const all = ctx.vfs.records();
  const tag = ctx.session.tag;
  return tag ? all.filter((l) => l.tags.some((t) => t.label === tag)) : all;
}

/** Fija lastIndexRecords, clampa la página y repinta el índice. */
function showIndex(ctx: CmdCtx, links: LinkItem[]): void {
  ctx.session.lastIndexRecords = links;
  const pages = Math.max(1, Math.ceil(links.length / ctx.session.pageSize));
  if (ctx.session.page >= pages) ctx.session.page = pages - 1;
  if (ctx.session.page < 0) ctx.session.page = 0;
  ctx.display({ view: "index", links, page: ctx.session.page, tag: ctx.session.tag, query: ctx.session.query });
}

/** ¿El argumento parece una RUTA (resoluble estrictamente) y no un id/slug? */
function looksLikePath(arg: string): boolean {
  return arg.startsWith("/") || arg.startsWith("~") || arg.startsWith(".") || arg.includes("/");
}

/** Resuelve el artículo de un argumento que puede ser RUTA (estricta) o id/slug
 *  pelado (laxo, sin barras). Lanza un error claro estilo unix si no existe. */
function resolveArticle(ctx: CmdCtx, arg: string | undefined, what: string): LinkItem {
  if (!arg) throw new Error(`uso: ${what} <id|ruta>`);
  let id: string | null;
  if (looksLikePath(arg)) {
    // Ruta: prueba primero la feed-relativa cruda (?display=<día>/<slug>.md), luego
    // la absoluta resuelta contra el cwd. Ambas van por idAtPath (ESTRICTO).
    id = ctx.vfs.idAtPath(arg) ?? ctx.vfs.idAtPath(resolvePath(ctx.session.cwd, arg));
    if (!id) throw new Error(`${arg}: No existe el fichero o el directorio`);
  } else {
    id = ctx.vfs.resolveId(arg);
    if (!id) throw new Error(`${arg}: artículo no encontrado`);
  }
  const link = ctx.vfs.get(id);
  if (!link) throw new Error(`${arg}: artículo no encontrado`);
  return link;
}

/** Un nodo del VFS resuelto desde un argumento, CLASIFICADO — la base de la
 *  robustez de paths: cada comando decide qué hacer (o qué error dar) según el
 *  tipo, en vez de fallar a ciegas. */
type ShellNode =
  | { kind: "article"; link: LinkItem; path: string }
  | { kind: "image"; photo: { id: string; name: string; bytes: number }; path: string }
  | { kind: "dir"; path: string; feed: boolean }
  | { kind: "text"; path: string; editable: boolean }
  | { kind: "missing"; path: string };

const FEED_DIR_RE = /^\/feed(\/\d{4}-\d{2}-\d{2})?$/;

/** Resuelve y CLASIFICA un argumento (id/slug o ruta) contra el VFS: artículo,
 *  imagen, directorio, fichero de texto (editable o no) o inexistente. */
function resolveNode(ctx: CmdCtx, arg: string): ShellNode {
  // 1) artículo por id/slug pelado (sin barras)
  if (!looksLikePath(arg)) {
    const id = ctx.vfs.resolveId(arg);
    const link = id ? ctx.vfs.get(id) : null;
    if (id && link) return { kind: "article", link, path: ctx.vfs.pathOf(id) ?? arg };
  }
  const abs = resolvePath(ctx.session.cwd, arg);
  // 2) artículo por ruta (estricta o feed-relativa)
  const pid = ctx.vfs.idAtPath(arg) ?? ctx.vfs.idAtPath(abs);
  const plink = pid ? ctx.vfs.get(pid) : null;
  if (pid && plink) return { kind: "article", link: plink, path: ctx.vfs.pathOf(pid) ?? abs };
  // 3) foto de ~/photos
  const photo = ctx.vfs.imageAt(abs);
  if (photo) return { kind: "image", photo, path: abs };
  // 4) directorio / fichero de texto / nada
  const st = ctx.vfs.stat(abs);
  if (st?.type === "dir") return { kind: "dir", path: abs, feed: FEED_DIR_RE.test(abs) };
  if (st?.type === "file") return { kind: "text", path: abs, editable: ctx.vfs.isEditable(abs) };
  return { kind: "missing", path: arg };
}

export const COMMANDS: Command[] = [
  /* ── ayuda / identidad ───────────────────────────────────────────── */
  {
    name: "help",
    aliases: ["?"],
    summary: "lista las órdenes disponibles",
    run: () => ({
      kind: "text",
      lines: [
        "órdenes disponibles:",
        ...COMMANDS.map((c) => `  ${c.name.padEnd(14)} ${c.summary}`),
        "",
        "tuberías estilo unix: article-index | filter --tag tool | display",
        "man <orden> para más detalle · ↑/↓ historial",
      ],
    }),
  },
  {
    name: "man",
    summary: "manual de una orden (man <orden>)",
    run: (args) => {
      const name = args[0];
      const cmd = name ? COMMANDS.find((c) => c.name === name || c.aliases?.includes(name)) : undefined;
      if (!cmd) return { kind: "text", lines: [`man: no hay entrada para ${name ?? "(vacío)"}`] };
      const alias = cmd.aliases?.length ? ` (alias: ${cmd.aliases.join(", ")})` : "";
      return { kind: "text", lines: [`${cmd.name}${alias} — ${cmd.summary}`, ...(cmd.help ?? [])] };
    },
  },
  {
    name: "whoami",
    summary: "usuario de la sesión",
    run: () => ({ kind: "text", lines: ["johnny"] }),
  },
  {
    name: "id",
    summary: "uid/gid de la sesión",
    run: () => ({
      kind: "text",
      lines: ["uid=1988(johnny) gid=1988(silverhand) groups=netfeed,arasaka,nomad"],
    }),
  },
  {
    name: "hostname",
    summary: "nombre de la máquina",
    run: () => ({ kind: "text", lines: ["mikoshi"] }),
  },
  {
    name: "uname",
    summary: "información del kernel (Arasaka)",
    help: [
      "uso: uname [-a]",
      "  imprime el nombre del kernel; -a vuelca toda la identificación.",
    ],
    run: (args) => {
      // -a / --all vuelca todo; el parser sólo conoce `--`, así que miramos también
      // la forma corta `-a` cruda en los argumentos.
      const { flags } = parseArgs(args, ["all"]);
      if (flags.all || args.includes("-a")) {
        return {
          kind: "text",
          lines: [
            "Arasaka mikoshi 2.0.77-soulkiller-arasaka #1 SMP PREEMPT aarch64 Mikoshi/Netfeed Arasaka/Linux",
          ],
        };
      }
      return { kind: "text", lines: ["Arasaka 2.0.77-soulkiller-arasaka"] };
    },
  },
  {
    name: "sudo",
    summary: "ejecuta como root — pide contraseña (aquí root es un mito)",
    help: [
      "uso: sudo <orden>",
      "  pide la contraseña de johnny. En esta máquina nadie la tiene:",
      "  ningún intento es válido. root no existe en Arasaka.",
    ],
    run: (_args, _stdin, ctx) => {
      ctx.requestAuth({ program: "sudo", prompt: "[sudo] password for johnny:" });
    },
  },
  {
    name: "su",
    summary: "cambia de usuario — pide contraseña (nunca válida)",
    help: [
      "uso: su [usuario]",
      "  pide la contraseña del usuario destino. No hay contraseña válida:",
      "  esta sesión es de johnny y de nadie más.",
    ],
    run: (_args, _stdin, ctx) => {
      ctx.requestAuth({ program: "su", prompt: "Password:" });
    },
  },
  {
    name: "uptime",
    summary: "tiempo y volumen del archivo",
    run: (_args, _stdin, ctx) => {
      const recs = ctx.vfs.records();
      if (!recs.length) return { kind: "text", lines: ["uptime: archivo vacío — aún no hay drops"] };
      const days = [...new Set(recs.map((r) => r.day))].sort();
      const earliest = days[0] ?? recs[0]!.day;
      const since = Date.now() - new Date(earliest).getTime();
      return {
        kind: "text",
        lines: [
          `up ${humanizeUptime(since)} · ${recs.length} señales en ${days.length} drops`,
          `primer despacho: ${earliest}`,
          "load average: 0.66, 0.42, 0.13",
        ],
      };
    },
  },

  /* ── filesystem ──────────────────────────────────────────────────── */
  {
    name: "ls",
    summary: "lista un directorio del VFS",
    run: (args, _stdin, ctx) => {
      const { positionals } = parseArgs(args);
      const arg = positionals[0];
      const path = arg ? resolvePath(ctx.session.cwd, arg) : ctx.session.cwd;
      if (!ctx.vfs.exists(path)) throw new Error(`${arg ?? path}: No existe el fichero o el directorio`);
      return { kind: "text", lines: ctx.vfs.list(path) };
    },
  },
  {
    name: "cat",
    summary: "imprime un fichero (prueba /etc/salmorejo.conf)",
    run: (args, _stdin, ctx) => {
      const { positionals } = parseArgs(args);
      if (!positionals.length) throw new Error("uso: cat <fichero>");
      const lines: string[] = [];
      for (const p of positionals) {
        const abs = resolvePath(ctx.session.cwd, p);
        const st = ctx.vfs.stat(abs);
        if (st?.type === "dir") {
          lines.push(`cat: ${p}: Es un directorio`);
          continue;
        }
        const content = ctx.vfs.read(abs);
        if (content === null) lines.push(`cat: ${p}: No existe el fichero o el directorio`);
        else lines.push(...content);
      }
      return { kind: "text", lines };
    },
  },
  {
    name: "pwd",
    summary: "directorio actual",
    run: (_args, _stdin, ctx) => ({ kind: "text", lines: [ctx.session.cwd] }),
  },
  {
    name: "cd",
    summary: "cambia de directorio (cd, cd .., cd /feed/<día>)",
    run: (args, _stdin, ctx) => {
      let target = parseArgs(args).positionals[0] ?? "~";
      // ~ y ~/sub → home; cd sin args → home.
      if (target === "~") target = "/home/johnny";
      else if (target.startsWith("~/")) target = `/home/johnny/${target.slice(2)}`;
      const abs = resolvePath(ctx.session.cwd, target);
      const st = ctx.vfs.stat(abs);
      if (!st) throw new Error(`${target}: No existe el fichero o el directorio`);
      if (st.type !== "dir") throw new Error(`${target}: No es un directorio`);
      ctx.session.cwd = abs;
    },
  },
  {
    name: "stat",
    summary: "metadatos de una ruta",
    run: (args, _stdin, ctx) => {
      const target = parseArgs(args).positionals[0];
      if (!target) throw new Error("uso: stat <ruta>");
      const st = ctx.vfs.stat(resolvePath(ctx.session.cwd, target));
      if (!st) throw new Error(`${target}: No existe el fichero o el directorio`);
      return { kind: "text", lines: [`${target}: ${st.type === "dir" ? "directorio" : "fichero"}, ${st.size} bytes`] };
    },
  },
  {
    name: "tree",
    summary: "árbol del VFS",
    run: (args, _stdin, ctx) => {
      const target = parseArgs(args).positionals[0];
      const abs = target ? resolvePath(ctx.session.cwd, target) : "/";
      return { kind: "text", lines: ctx.vfs.tree(abs) };
    },
  },
  {
    name: "echo",
    summary: "imprime sus argumentos",
    run: (args) => ({ kind: "text", lines: [args.join(" ")] }),
  },

  /* ── el índice y los artículos (DATOS) ───────────────────────────── */
  {
    name: "article-index",
    aliases: ["index"],
    summary: "lista el archivo cronológico como registros",
    help: [
      "uso: article-index [--chronological] [--reverse] [--amount N] [--batch B] [ruta]",
      "  Sin flags devuelve TODO el archivo (reciente→antiguo). `display` pagina.",
      "  --amount N --batch B corta un lote concreto (B 0-based).",
    ],
    run: (args, _stdin, ctx) => {
      const { flags } = parseArgs(args, ["chronological", "reverse"]);
      // article-index es el "todo el archivo": resetea los ejes de vista (tag/búsqueda).
      ctx.session.tag = null;
      ctx.session.query = null;
      let links = ctx.vfs.records();
      if (flags.reverse) links = [...links].reverse();
      const amount = typeof flags.amount === "string" ? Number.parseInt(flags.amount, 10) : undefined;
      const batch = typeof flags.batch === "string" ? Number.parseInt(flags.batch, 10) : 0;
      if (amount && amount > 0) {
        const start = Math.max(0, batch) * amount;
        links = links.slice(start, start + amount);
      }
      return { kind: "records", links };
    },
  },
  {
    name: "article-loader",
    aliases: ["load"],
    summary: "carga un artículo como registro (article-loader <id|ruta>)",
    run: (args, _stdin, ctx) => {
      const link = resolveArticle(ctx, parseArgs(args).positionals[0], "article-loader");
      return { kind: "record", link };
    },
  },
  {
    name: "filter",
    aliases: ["filters"],
    summary: 'filtra por tag (filter --tag tool | filters "tool,video")',
    run: (args, stdin, ctx) => {
      const { positionals, flags } = parseArgs(args);
      const tagArg = typeof flags.tag === "string" ? flags.tag : positionals[0];
      const tags = tagArg ? tagArg.split(",").map((s) => s.trim()).filter(Boolean) : [];
      const base = stdin?.kind === "records" ? stdin.links : ctx.vfs.records();
      ctx.session.page = 0;
      ctx.session.tag = tags.length === 1 ? (tags[0] ?? null) : null;
      ctx.session.query = null; // filtrar por tag limpia la búsqueda (eje propio)
      if (!tags.length) return { kind: "records", links: base };
      const set = new Set(tags);
      return { kind: "records", links: base.filter((l) => l.tags.some((t) => set.has(t.label))) };
    },
  },
  {
    name: "grep",
    aliases: ["search"],
    summary: "busca difuso en el archivo (grep <texto>)",
    run: (args, stdin, ctx) => {
      const q = parseArgs(args).positionals.join(" ");
      const base = stdin?.kind === "records" ? stdin.links : ctx.vfs.records();
      // La búsqueda es su propio eje (global): registra la query y limpia el tag.
      ctx.session.query = q || null;
      ctx.session.page = 0;
      if (q) ctx.session.tag = null;
      if (!q) return { kind: "records", links: base };
      return { kind: "records", links: fuzzySearch(makeFuse(base), q) };
    },
  },
  {
    name: "find",
    summary: "busca registros por nombre/tag (find --name x --tag y)",
    run: (args, _stdin, ctx) => {
      const { flags } = parseArgs(args);
      return {
        kind: "records",
        links: ctx.vfs.find({
          name: typeof flags.name === "string" ? flags.name : undefined,
          tag: typeof flags.tag === "string" ? flags.tag : undefined,
        }),
      };
    },
  },
  {
    name: "head",
    summary: "primeros N elementos del stream (head [N])",
    run: (args, stdin) => {
      if (!stdin) return;
      const { positionals, flags } = parseArgs(args);
      const raw = typeof flags.lines === "string" ? flags.lines : positionals[0];
      const n = raw ? Number.parseInt(raw, 10) : 10;
      if (stdin.kind === "records") return { kind: "records", links: stdin.links.slice(0, n) };
      if (stdin.kind === "text") return { kind: "text", lines: stdin.lines.slice(0, n) };
      return stdin;
    },
  },
  {
    name: "sort",
    summary: "ordena registros por día (sort [--reverse])",
    run: (args, stdin) => {
      if (!stdin || stdin.kind !== "records") return stdin ?? undefined;
      const { flags } = parseArgs(args, ["reverse"]);
      const links = [...stdin.links].sort((a, b) => a.day.localeCompare(b.day));
      if (flags.reverse) links.reverse();
      return { kind: "records", links };
    },
  },

  /* ── el sink: pinta el viewport ──────────────────────────────────── */
  {
    name: "display",
    aliases: ["view"],
    summary: "carga un fichero/ruta en el CRT (feed, ficha o visor de texto)",
    help: [
      "uso: display <ruta>   ·   … | display",
      "  Carga SIEMPRE algo en el CRT, según lo que sea la ruta:",
      "    · un directorio del feed (/feed, /feed/<día>) → el índice",
      "    · un artículo (.md/.json o su slug) → la ficha dedicada",
      "    · una foto de ~/photos → el visor de imágenes (glitch aleatorio)",
      "    · cualquier otro fichero (/etc/motd, all.md, rss.xml…) → visor de texto",
      "    · un directorio normal → aviso en consola + SIGNAL LOST",
      "    · una ruta inexistente → SIGNAL LOST (el «404» del CRT)",
      "  El botón «◂ ARCHIVO» para volver está siempre disponible.",
    ],
    run: (args, stdin, ctx) => {
      // display <ruta>: sin stdin pero con argumento → resuelve y CLASIFICA el
      // nodo, y carga lo que toque en el CRT. Reflejo exacto del ?display= de la URL.
      if (!stdin) {
        const { positionals } = parseArgs(args);
        const arg = positionals[0];
        if (!arg) {
          ctx.print(["display: nada que mostrar — usa una tubería (… | display) o display <ruta>"]);
          return;
        }
        const node = resolveNode(ctx, arg);
        switch (node.kind) {
          case "article":
            ctx.display({ view: "article", link: node.link });
            return;
          case "image":
            ctx.display({ view: "image", path: node.path, name: node.photo.name, fragmentId: node.photo.id });
            return;
          case "dir":
            if (node.feed) {
              // El feed (todo, o filtrado por día). Resetea los ejes de vista.
              const day = node.path.match(/^\/feed\/(\d{4}-\d{2}-\d{2})$/)?.[1];
              ctx.session.tag = null;
              ctx.session.query = null;
              ctx.session.page = 0;
              showIndex(ctx, day ? ctx.vfs.records().filter((l) => l.day === day) : ctx.vfs.records());
            } else {
              // Un directorio normal no se "muestra": aviso + SIGNAL LOST.
              ctx.print([`display: ${arg}: es un directorio — no se puede mostrar`]);
              ctx.display({ view: "signal-lost", path: arg });
            }
            return;
          case "text":
            ctx.display({ view: "text", path: node.path, lines: ctx.vfs.read(node.path) ?? [] });
            return;
          case "missing":
            ctx.display({ view: "signal-lost", path: arg });
            return;
        }
      }
      if (stdin.kind === "record") {
        ctx.display({ view: "article", link: stdin.link });
        return;
      }
      if (stdin.kind === "records") {
        showIndex(ctx, stdin.links);
        return;
      }
      ctx.print(stdin.lines);
    },
  },

  /* ── navegación / acciones (repintan el viewport) ────────────────── */
  {
    name: "next",
    summary: "página siguiente del índice",
    run: (_args, _stdin, ctx) => {
      const pages = Math.max(1, Math.ceil(ctx.session.lastIndexRecords.length / ctx.session.pageSize));
      ctx.session.page = Math.min(ctx.session.page + 1, pages - 1);
      showIndex(ctx, ctx.session.lastIndexRecords);
    },
  },
  {
    name: "prev",
    aliases: ["previous"],
    summary: "página anterior del índice",
    run: (_args, _stdin, ctx) => {
      ctx.session.page = Math.max(ctx.session.page - 1, 0);
      showIndex(ctx, ctx.session.lastIndexRecords);
    },
  },
  {
    name: "back",
    summary: "vuelve al índice",
    run: (_args, _stdin, ctx) => {
      const links = ctx.session.lastIndexRecords.length ? ctx.session.lastIndexRecords : activeRecords(ctx);
      showIndex(ctx, links);
    },
  },
  {
    name: "unfilter",
    summary: "quita el filtro de tag",
    run: (_args, _stdin, ctx) => {
      ctx.session.tag = null;
      ctx.session.query = null;
      ctx.session.page = 0;
      showIndex(ctx, ctx.vfs.records());
    },
  },
  {
    name: "open",
    summary: "abre un artículo (open <id|ruta>) o el original (open --external …)",
    run: (args, _stdin, ctx) => {
      const { positionals, flags } = parseArgs(args, ["external"]);
      const arg = positionals[0];
      if (!arg) throw new Error("uso: open <id|ruta>");
      const node = resolveNode(ctx, arg);
      if (node.kind !== "article") {
        if (node.kind === "image") throw new Error(`${arg}: es una imagen — prueba: display ${arg}`);
        if (node.kind === "dir") throw new Error(`${arg}: es un directorio — prueba: display ${arg}`);
        if (node.kind === "text") throw new Error(`${arg}: no es un artículo — prueba: display ${arg}`);
        throw new Error(`${arg}: no existe el fichero o el directorio`);
      }
      if (flags.external) {
        ctx.fx.openExternal(node.link.url);
        return { kind: "text", lines: [`abriendo ${node.link.url}`] };
      }
      // Emite el registro a stdout: el tail (o `| display`) pinta la ficha. Único
      // punto de render → `open x` y `open x | display` no duplican la ficha.
      return { kind: "record", link: node.link };
    },
  },
  {
    name: "links",
    aliases: ["lynx", "w3m", "xdg-open"],
    summary: "abre una URL (o un artículo) en una pestaña nueva",
    help: [
      "uso: links <url|id>",
      "  el navegador de la terminal: abre el original en otra pestaña.",
      "  acepta una URL http(s) o el id/ruta de un artículo del archivo.",
    ],
    run: (args, _stdin, ctx) => {
      const target = parseArgs(args).positionals[0];
      if (!target) throw new Error("uso: links <url|id>");
      let url = target;
      if (!/^https?:\/\//i.test(target)) {
        const node = resolveNode(ctx, target);
        if (node.kind !== "article") throw new Error(`${target}: no es una URL ni un artículo`);
        url = node.link.url;
      }
      ctx.fx.openExternal(url);
      return { kind: "text", lines: [`links: abriendo ${url} …`] };
    },
  },
  {
    name: "xclip",
    aliases: ["pbcopy", "clip"],
    summary: "copia texto al portapapeles (xclip <texto>  o  … | xclip)",
    run: (args, stdin, ctx) => {
      const text = args.length
        ? args.join(" ")
        : stdin?.kind === "text"
          ? stdin.lines.join("\n")
          : stdin?.kind === "record"
            ? stdin.link.url
            : "";
      if (!text) throw new Error("uso: xclip <texto>  (o  cat <fichero> | xclip)");
      const ok = ctx.fx.copyToClipboard(text);
      return { kind: "text", lines: [ok ? `xclip: copiado (${text.length} bytes)` : text] };
    },
  },
  {
    name: "link",
    summary: "imprime el permalink (?display=…) de un artículo (link <id> | xclip copia)",
    run: (args, _stdin, ctx) => {
      const arg = parseArgs(args).positionals[0];
      if (!arg) throw new Error("uso: link <id|ruta>");
      const node = resolveNode(ctx, arg);
      if (node.kind !== "article") throw new Error(`${arg}: no es un artículo`);
      const url = linkPermalink(ctx.vfs.pathOf(node.link.id) ?? node.link.id);
      return { kind: "text", lines: [url] };
    },
  },
  {
    name: "rss",
    aliases: ["feed"],
    summary: "imprime la URL del feed RSS (rss --open lo abre · rss | xclip copia)",
    help: [
      "El feed vive en /feed.xml (los enlaces más recientes, RSS 2.0).",
      "  rss          imprime la URL del feed",
      "  rss --open   lo abre en otra pestaña",
      "  rss | xclip  copia la URL al portapapeles",
    ],
    run: (args, _stdin, ctx) => {
      const { flags } = parseArgs(args, ["open"]);
      const origin = typeof window !== "undefined" ? window.location.origin : "";
      const url = `${origin}/feed.xml`;
      if (flags.open) {
        ctx.fx.openExternal(url);
        return { kind: "text", lines: [`rss: abriendo ${url}`] };
      }
      return { kind: "text", lines: [url] };
    },
  },
  {
    name: "rm",
    summary: "borra un artículo de ESTA sesión (en memoria; F5 lo restaura)",
    run: (args, _stdin, ctx) => {
      const arg = parseArgs(args).positionals[0];
      if (!arg) throw new Error("uso: rm <id|ruta>");
      const node = resolveNode(ctx, arg);
      if (node.kind !== "article") {
        if (node.kind === "dir") throw new Error(`${arg}: es un directorio`);
        if (node.kind === "missing") throw new Error(`${arg}: no existe el fichero o el directorio`);
        throw new Error(`${arg}: no se puede borrar (sólo los artículos del feed son mutables)`);
      }
      ctx.vfs.rm(node.link.id);
      ctx.print([`rm: '${node.link.id}' eliminado de esta sesión — F5 lo restaura`]);
      showIndex(ctx, activeRecords(ctx));
    },
  },
  {
    name: "vi",
    aliases: ["nano", "edit", "vim"],
    summary: "edita un artículo o un fichero de texto en memoria (mini-editor táctil)",
    help: [
      "uso: vi <fichero|artículo>",
      "  abre el editor si la ruta EXISTE y es texto editable (artículo, /etc/motd,",
      "  ~/README…). Una foto o un directorio no se editan; un generado (/feed/all.md,",
      "  rss.xml) es de sólo lectura. F5 descarta los cambios.",
    ],
    run: (args, _stdin, ctx) => {
      const arg = parseArgs(args).positionals[0];
      if (!arg) throw new Error("uso: vi <fichero|artículo>");
      const node = resolveNode(ctx, arg);
      switch (node.kind) {
        case "article":
          ctx.fx.openEditor({ kind: "article", id: node.link.id });
          return;
        case "text":
          if (!node.editable) throw new Error(`${arg}: fichero generado de sólo lectura`);
          ctx.fx.openEditor({ kind: "file", path: node.path });
          return;
        case "image":
          throw new Error(`${arg}: es una imagen (binario), no se puede editar`);
        case "dir":
          throw new Error(`${arg}: es un directorio`);
        case "missing":
          throw new Error(`${arg}: no existe el fichero o el directorio`);
      }
    },
  },

  /* ── máquina / efectos ───────────────────────────────────────────── */
  {
    name: "theme",
    aliases: ["accent", "color"],
    summary: "cambia el color de acento del CRT en vivo (theme <color>)",
    help: [
      "uso: theme <color>",
      `  colores: ${Object.keys(THEMES).join(", ")}`,
      "  retematiza el CRT en tiempo real — sólo esta sesión; F5 restaura.",
      "  theme         lista los colores disponibles",
      "  theme reset   vuelve al acento de fábrica",
      "  ej: theme ambar · theme neon · theme reset",
    ],
    run: (args, _stdin, ctx) => {
      const name = (args[0] ?? "").toLowerCase();
      if (!name || name === "--help" || name === "-h") {
        return {
          kind: "text",
          lines: ["uso: theme <color>", `  colores: ${Object.keys(THEMES).join(", ")}`, "  theme reset vuelve al de fábrica"],
        };
      }
      if (name === "reset" || name === "default") {
        ctx.fx.setAccent(null);
        return { kind: "text", lines: ["theme: acento restaurado (de fábrica)"] };
      }
      const hex = THEMES[name];
      if (!hex) {
        return {
          kind: "text",
          lines: [`theme: color desconocido: ${name}`, `  colores: ${Object.keys(THEMES).join(", ")}`],
        };
      }
      ctx.fx.setAccent(hex);
      return { kind: "text", lines: [`theme: acento → ${name} (${hex})`] };
    },
  },
  {
    name: "scope",
    summary: "cambia la figura del osciloscopio (scope --help)",
    run: (args, _stdin, ctx) => {
      const arg = args[0];
      if (!arg || arg === "--help" || arg === "-h") {
        return {
          kind: "text",
          lines: ["uso: scope <forma>", `  formas: ${WAVES.join(", ")}`, "  ej: scope sine"],
        };
      }
      if (!WAVES.includes(arg as Waveform)) {
        return { kind: "text", lines: [`scope: forma desconocida: ${arg}`, "prueba 'scope --help'"] };
      }
      ctx.fx.setWave(arg as Waveform);
      ctx.fx.ping();
      return { kind: "text", lines: [`scope: traza → ${arg}`] };
    },
  },
  {
    name: "crt",
    summary: "enciende / apaga el tubo (crt on|off)",
    run: (args, _stdin, ctx) => {
      const sub = args[0];
      if (sub === "on") {
        ctx.fx.setCrt(true);
        return { kind: "text", lines: ["crt: tubo encendido"] };
      }
      if (sub === "off") {
        ctx.fx.setCrt(false);
        return { kind: "text", lines: ["crt: apagando…"] };
      }
      return { kind: "text", lines: ["uso: crt <on|off>"] };
    },
  },
  {
    name: "fx",
    aliases: ["effects", "efectos"],
    summary: "activa / desactiva los efectos visuales (fx on|off)",
    help: [
      "uso: fx <on|off>",
      "  off: modo plano y legible — apaga glitch, scanlines en movimiento, el",
      "       glow neón del acento y las animaciones (boot, Matrix, flicker).",
      "  on:  restaura el show completo.",
      "  es una preferencia de comodidad: PERSISTE entre recargas (no es dato",
      "  del feed). El mismo toggle vive en el botón ✦ de la barra superior.",
    ],
    run: (args, _stdin, ctx) => {
      const sub = (args[0] ?? "").toLowerCase();
      if (sub === "on" || sub === "off") {
        ctx.fx.setFx(sub === "on");
        return {
          kind: "text",
          lines: [`fx: efectos ${sub === "on" ? "activados" : "desactivados"}`],
        };
      }
      return { kind: "text", lines: ["uso: fx <on|off>"] };
    },
  },
  {
    name: "reboot",
    aliases: ["reset-machine"],
    summary: "reinicia la máquina (vuelve a ~, limpia todo y re-arranca el boot)",
    help: [
      "uso: reboot",
      "  como un reinicio de verdad: vuelve a ~, limpia la consola, deja el feed",
      "  en la raíz de la web (URL limpia) y reproduce la secuencia de arranque.",
    ],
    run: (_args, _stdin, ctx) => {
      // Reinicio limpio: cwd → ~, consola en blanco, sin tag/página, índice en la
      // raíz (showIndex → syncUrl limpia la URL a "/") y la secuencia de boot.
      ctx.session.cwd = "/home/johnny";
      ctx.session.tag = null;
      ctx.session.page = 0;
      ctx.clearScreen();
      showIndex(ctx, ctx.vfs.records());
      ctx.fx.reboot();
    },
  },
  {
    name: "soulkiller",
    summary: "haz un backup de tu alma",
    run: (_args, _stdin, ctx) => {
      ctx.fx.soulkiller();
      return {
        kind: "text",
        lines: ["[SOULKILLER] confirma el backup de conciencia en pantalla… no hay marcha atrás."],
      };
    },
  },

  /* ── consola ─────────────────────────────────────────────────────── */
  {
    name: "clear",
    aliases: ["cls"],
    summary: "limpia la consola",
    run: (_args, _stdin, ctx) => {
      ctx.clearScreen();
    },
  },
  {
    name: "history",
    summary: "historial de órdenes de esta sesión",
    run: (_args, _stdin, ctx) => ({
      kind: "text",
      lines: ctx.session.history.length
        ? ctx.session.history.map((h, i) => `${String(i + 1).padStart(4, " ")}  ${h}`)
        : ["(historial vacío)"],
    }),
  },
];

/** Stream vacío de texto (helper para tests/consumidores). */
export const EMPTY_TEXT: Stream = { kind: "text", lines: [] };
