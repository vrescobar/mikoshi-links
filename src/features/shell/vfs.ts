// vfs.ts — el filesystem virtual de NetFeed.
//
// Se monta en cada arranque desde el corpus de la REST API (api.allLinks). Cada
// enlace es un fichero bajo /feed/<día>/<id>.json (y su gemelo .md sintético).
// Las mutaciones (rm, patch desde el editor) viven en un OVERLAY EN MEMORIA: no
// tocan el servidor, ni la BD, ni localStorage. F5 reconstruye el VFS prístino.
//
// 🔒 Fat-client: este módulo NUNCA escribe a ningún sitio fuera de su propio
// estado en RAM. Sólo lectura hacia el exterior (lo hace quien lo construye).
import type { LinkItem } from "../../lib/api";
import type { Vfs } from "./types";

/** Estado de mutación de un registro (sólo en memoria). */
interface Overlay {
  removed?: boolean;
  patch?: Partial<LinkItem>;
}

/** Normaliza una ruta absoluta: colapsa `//`, quita la barra final (salvo raíz). */
export function normalizePath(path: string): string {
  const collapsed = `/${path}`.replace(/\/+/g, "/");
  if (collapsed.length > 1 && collapsed.endsWith("/")) return collapsed.slice(0, -1);
  return collapsed;
}

/** Une el cwd con un argumento (ruta absoluta o relativa). Resuelve `.`/`..`. */
export function resolvePath(cwd: string, arg: string): string {
  const base = arg.startsWith("/") ? arg : `${cwd}/${arg}`;
  const parts = base.split("/").filter(Boolean);
  const stack: string[] = [];
  for (const part of parts) {
    if (part === ".") continue;
    if (part === "..") stack.pop();
    else stack.push(part);
  }
  return `/${stack.join("/")}`;
}

const MOTD = [
  "  Netfeed Salmorejo Perfecto — nodo independiente.",
  "  Sin cuentas. Sin cookies. Sin telemetría. Sólo enlaces.",
  '  "La información quiere ser fría."',
].join("\n");

const SALMOREJO_CONF = [
  "# /etc/salmorejo.conf — receta canónica (no editar en caliente)",
  "[base]",
  "tomate_maduro     = 1000g   # pera, bien rojo",
  "pan_telera        = 200g    # del día anterior, sin corteza",
  "ajo               = 1diente # con moderación, cunde",
  "aceite_oliva_virg = 100ml   # AOVE, en hilo, emulsionando",
  "vinagre_jerez     = 10ml",
  "sal               = al_gusto",
  "",
  "[topping]",
  "huevo_duro        = picado",
  "jamon             = tacos",
  "",
  "# nota: servir MUY frío. El salmorejo perfecto no se negocia.",
].join("\n");

const README = [
  "Si estás leyendo esto, ya sabes demasiado.",
  "Todo lo que ves es un fat-client: 'rm' y 'edit' sólo cambian esta sesión.",
  "Un F5 lo restaura todo. Prueba 'soulkiller' si te atreves. — J.S.",
].join("\n");

/** Ficheros estáticos del sistema (no derivados del corpus). */
const STATIC_FILES: Record<string, string> = {
  "/etc/motd": MOTD,
  "/etc/salmorejo.conf": SALMOREJO_CONF,
  "/home/johnny/README": README,
};

/** Construye un VFS sobre un corpus de enlaces. El corpus se asume ya ordenado
 *  cronológicamente inverso (como lo entrega api.allLinks). */
export function createVfs(corpus: LinkItem[]): Vfs {
  // Índices inmutables sobre el corpus original.
  const byId = new Map<string, LinkItem>();
  for (const l of corpus) byId.set(l.id, l);
  const overlay = new Map<string, Overlay>();

  const isRemoved = (id: string): boolean => overlay.get(id)?.removed === true;

  const withPatch = (link: LinkItem): LinkItem => {
    const patch = overlay.get(link.id)?.patch;
    return patch ? { ...link, ...patch } : link;
  };

  const records = (): LinkItem[] =>
    corpus.filter((l) => !isRemoved(l.id)).map(withPatch);

  const get = (id: string): LinkItem | null => {
    const base = byId.get(id);
    if (!base || isRemoved(id)) return null;
    return withPatch(base);
  };

  // día → ids (en orden del corpus), recalculado contra borrados al vuelo.
  const daysIndex = (): Map<string, string[]> => {
    const m = new Map<string, string[]>();
    for (const l of corpus) {
      if (isRemoved(l.id)) continue;
      const arr = m.get(l.day) ?? [];
      arr.push(l.id);
      m.set(l.day, arr);
    }
    return m;
  };

  const resolveId = (idOrPath: string): string | null => {
    if (byId.has(idOrPath)) return idOrPath;
    const norm = normalizePath(idOrPath);
    const m = norm.match(/^\/feed\/[^/]+\/(.+?)(?:\.json|\.md)?$/);
    if (m && m[1] && byId.has(m[1])) return m[1];
    // último segmento sin extensión
    const base = norm.split("/").pop() ?? "";
    const stripped = base.replace(/\.(json|md)$/, "");
    return byId.has(stripped) ? stripped : null;
  };

  const linkJson = (link: LinkItem): string => JSON.stringify(link, null, 2);

  const tagsLine = (link: LinkItem): string =>
    link.tags.map((t) => t.label).join(", ");

  const toMarkdown = (id: string): string | null => {
    const link = get(id);
    if (!link) return null;
    return [
      "---",
      `title: ${link.title}`,
      `url: ${link.url}`,
      `domain: ${link.domain}`,
      `day: ${link.day}`,
      `tags: ${tagsLine(link)}`,
      "---",
      "",
      link.summary ?? "",
      "",
    ].join("\n");
  };

  const fromMarkdown = (md: string): Partial<LinkItem> => {
    const lines = md.split("\n");
    const out: Partial<LinkItem> = {};
    let inBody = false;
    const body: string[] = [];
    let seenFence = 0;
    for (const raw of lines) {
      if (raw.trim() === "---") {
        seenFence += 1;
        if (seenFence === 2) inBody = true;
        continue;
      }
      if (!inBody && seenFence === 1) {
        const m = raw.match(/^(\w+):\s*(.*)$/);
        if (m && m[1] && m[2] !== undefined) {
          const key = m[1];
          const val = m[2].trim();
          if (key === "title") out.title = val;
          else if (key === "url") out.url = val;
          else if (key === "domain") out.domain = val;
        }
      } else if (inBody) {
        body.push(raw);
      }
    }
    out.summary = body.join("\n").trim() || null;
    return out;
  };

  const dirChildren = (path: string): string[] | null => {
    const norm = normalizePath(path);
    if (norm === "/") return ["etc", "feed", "home"];
    if (norm === "/etc") return ["motd", "salmorejo.conf"];
    if (norm === "/home") return ["johnny"];
    if (norm === "/home/johnny") return ["README", "history"];
    if (norm === "/feed") {
      const days = [...daysIndex().keys()].sort().reverse();
      return [...days, "all", "rss.xml"];
    }
    const dayMatch = norm.match(/^\/feed\/([^/]+)$/);
    if (dayMatch && dayMatch[1]) {
      const ids = daysIndex().get(dayMatch[1]);
      if (ids) return ids.flatMap((id) => [`${id}.json`, `${id}.md`]);
    }
    return null;
  };

  const readFile = (path: string): string | null => {
    const norm = normalizePath(path);
    const stat = STATIC_FILES[norm];
    if (stat !== undefined) return stat;
    if (norm === "/feed/all") {
      return records()
        .map((l, i) => `${String(i + 1).padStart(3, "0")}  ${l.day}  ${l.id}  ${l.title}`)
        .join("\n");
    }
    if (norm === "/feed/rss.xml") {
      const items = records()
        .slice(0, 20)
        .map(
          (l) =>
            `  <item><title>${l.title}</title><link>${l.url}</link><guid>${l.id}</guid></item>`,
        )
        .join("\n");
      return [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<rss version="2.0"><channel>',
        "  <title>Netfeed Salmorejo</title>",
        items,
        "</channel></rss>",
      ].join("\n");
    }
    const id = resolveId(norm);
    if (id) {
      const link = get(id);
      if (!link) return null;
      if (norm.endsWith(".md")) return toMarkdown(id);
      return linkJson(link);
    }
    return null;
  };

  return {
    list(path) {
      const children = dirChildren(path);
      if (children) return children;
      // si es un fichero, `ls fichero` lo lista a sí mismo (estilo unix)
      if (readFile(path) !== null) return [normalizePath(path)];
      return [];
    },
    read(path) {
      const content = readFile(path);
      return content === null ? null : content.split("\n");
    },
    exists(path) {
      return dirChildren(path) !== null || readFile(path) !== null;
    },
    stat(path) {
      if (dirChildren(path) !== null) return { type: "dir", size: 0 };
      const content = readFile(path);
      if (content !== null) return { type: "file", size: content.length };
      return null;
    },
    tree(path = "/") {
      const out: string[] = [];
      const walk = (p: string, depth: number) => {
        const children = dirChildren(p);
        if (!children) return;
        for (const child of children) {
          const full = normalizePath(`${p}/${child}`);
          out.push(`${"  ".repeat(depth)}${child}`);
          if (dirChildren(full)) walk(full, depth + 1);
        }
      };
      out.push(normalizePath(path));
      walk(normalizePath(path), 1);
      return out;
    },
    records,
    find({ name, tag }) {
      const q = name?.toLowerCase();
      return records().filter((l) => {
        if (tag && !l.tags.some((t) => t.label === tag)) return false;
        if (q && !(`${l.title} ${l.domain}`.toLowerCase().includes(q))) return false;
        return true;
      });
    },
    resolveId,
    get,
    rm(id) {
      if (!byId.has(id)) return false;
      const cur = overlay.get(id) ?? {};
      overlay.set(id, { ...cur, removed: true });
      return true;
    },
    patch(id, fields) {
      if (!byId.has(id)) return false;
      const cur = overlay.get(id) ?? {};
      overlay.set(id, { ...cur, patch: { ...cur.patch, ...fields } });
      return true;
    },
    toMarkdown,
    fromMarkdown,
    reset() {
      overlay.clear();
    },
  };
}
