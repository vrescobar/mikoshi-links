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
        const content = ctx.vfs.read(resolvePath(ctx.session.cwd, p));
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
      "    · cualquier otro fichero (/etc/motd, all.md, rss.xml…) → visor de texto",
      "  El botón «◂ ARCHIVO» para volver está siempre disponible.",
    ],
    run: (args, stdin, ctx) => {
      // display <ruta>: sin stdin pero con argumento → resuelve el nodo y lo
      // carga en el CRT. Es el reflejo exacto del ?display= de la URL.
      if (!stdin) {
        const { positionals } = parseArgs(args);
        const arg = positionals[0];
        if (!arg) {
          ctx.print(["display: nada que mostrar — usa una tubería (… | display) o display <ruta>"]);
          return;
        }
        const abs = resolvePath(ctx.session.cwd, arg);
        // 1) ¿artículo? — por ruta ESTRICTA (idAtPath) o por id/slug pelado.
        const id = looksLikePath(arg)
          ? (ctx.vfs.idAtPath(arg) ?? ctx.vfs.idAtPath(abs))
          : ctx.vfs.resolveId(arg);
        if (id) {
          const link = ctx.vfs.get(id);
          if (link) {
            ctx.display({ view: "article", link });
            return;
          }
        }
        // 2) ¿una foto de ~/photos? → visor de imágenes con glitch aleatorio.
        const img = ctx.vfs.imageAt(abs);
        if (img) {
          ctx.display({ view: "image", path: abs, name: img.name, fragmentId: img.id });
          return;
        }
        // 3) ¿directorio? → el feed (índice). Un día concreto filtra ese día.
        const st = ctx.vfs.stat(abs);
        if (st?.type === "dir") {
          const day = abs.match(/^\/feed\/(\d{4}-\d{2}-\d{2})$/)?.[1];
          const links = day ? ctx.vfs.records().filter((l) => l.day === day) : ctx.vfs.records();
          ctx.session.page = 0;
          showIndex(ctx, links);
          return;
        }
        // 4) cualquier otro fichero legible → visor de texto genérico en el CRT.
        const content = ctx.vfs.read(abs);
        if (content !== null) {
          ctx.display({ view: "text", path: abs, lines: content });
          return;
        }
        // 5) ruta errónea / nada que visualizar → SIGNAL LOST (el "404" del CRT).
        ctx.display({ view: "signal-lost", path: arg });
        return;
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
      const link = resolveArticle(ctx, positionals[0], "open");
      if (flags.external) {
        ctx.fx.openExternal(link.url);
        return { kind: "text", lines: [`abriendo ${link.url}`] };
      }
      // Emite el registro a stdout: el tail (o `| display`) pinta la ficha. Único
      // punto de render → `open x` y `open x | display` no duplican la ficha.
      return { kind: "record", link };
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
        const link = resolveArticle(ctx, target, "links");
        url = link.url;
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
      const link = resolveArticle(ctx, parseArgs(args).positionals[0], "link");
      const url = linkPermalink(ctx.vfs.pathOf(link.id) ?? link.id);
      return { kind: "text", lines: [url] };
    },
  },
  {
    name: "rm",
    summary: "borra un artículo de ESTA sesión (en memoria; F5 lo restaura)",
    run: (args, _stdin, ctx) => {
      const { positionals } = parseArgs(args);
      const link = resolveArticle(ctx, positionals[0], "rm");
      ctx.vfs.rm(link.id);
      ctx.print([`rm: '${link.id}' eliminado de esta sesión — F5 lo restaura`]);
      showIndex(ctx, activeRecords(ctx));
    },
  },
  {
    name: "vi",
    aliases: ["nano", "edit", "vim"],
    summary: "edita un artículo en memoria (mini-editor táctil)",
    run: (args, _stdin, ctx) => {
      const link = resolveArticle(ctx, parseArgs(args).positionals[0], "vi");
      ctx.fx.openEditor(link.id);
    },
  },

  /* ── máquina / efectos ───────────────────────────────────────────── */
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
    summary: "··· no lo ejecutes ···",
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
