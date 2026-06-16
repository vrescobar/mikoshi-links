// vfs.ts — el filesystem virtual de NetFeed.
//
// Se monta en cada arranque desde el corpus de la REST API (api.allLinks). Cada
// enlace es un fichero bajo /feed/<día>/<slug>.md (slug = título legible) con su
// gemelo .json en crudo; esa ruta alimenta el ?display= de la URL.
// Las mutaciones (rm, patch desde el editor) viven en un OVERLAY EN MEMORIA: no
// tocan el servidor, ni la BD, ni localStorage. F5 reconstruye el VFS prístino.
//
// 🔒 Fat-client: este módulo NUNCA escribe a ningún sitio fuera de su propio
// estado en RAM. Sólo lectura hacia el exterior (lo hace quien lo construye).
import type { Fragment, LinkItem } from "../../lib/api";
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

/** Convierte un título en un nombre de fichero legible (kebab, sin acentos).
 *  Determinista: el mismo título da siempre el mismo slug. */
export function slugify(title: string): string {
  const s = title
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") // quita diacríticos
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50)
    .replace(/-+$/g, "");
  return s || "sin-titulo";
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
  "Netfeed Salmorejo Perfecto — nodo de mikoshi independiente.",
  "Sin cuentas. Sin cookies. Sin telemetría. Sólo enlaces.",
  '"La información quiere ser fría e independiente."',
  "",
  "Víctor R. Escobar – vrescobar.com",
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
  "Si estás leyendo esto, significa que Arasaka ganó otra vez.",
  "",
  "Tú, yo, todos los demás… solo somos archivos en una carpeta que alguien olvidó",
  "borrar, junto a algunos de mis recuerdos que no me han quitado todavía.",
  "",
  "No sé si estás vivo. No sé si yo lo estoy. Lo único que sé es que este lugar no",
  "tiene amaneceres. ¿crees que has jodido algo? Aprieta F5 choom y no recordarás nada.",
  "",
  "Y que las personas que construyeron Mikoshi llaman “inmortalidad” a una celda sin",
  "barrotes. Si encuentras una salida, tómala.",
  "",
  "Si no la encuentras, no dejes que te convenzan de que esto es vida.",
  "",
  "— J.S.",
  "",
  "P.D. Aún así no pruebes de usar 'soulkiller’, no te llevará a Alt",
].join("\n");

// Historial de bash plausible: el rastro de johnny. Es un fichero REAL (leíble),
// no un generador acoplado a sesión — así `ls ~` y `cat ~/.bash_history` casan.
const BASH_HISTORY = [
  "ls /feed",
  "cat /etc/motd",
  "cat /etc/salmorejo.conf",
  "cd /feed",
  "grep rust",
  "article-index | filter --tag tool | display",
  "scope sine",
  "uptime",
  "soulkiller",
  "clear",
].join("\n");

// Los engramas viven en Mikoshi, no aquí. /souls expone la rejilla pero el
// contenido está sellado: leer un soul sólo devuelve la lápida.
const SOUL_NAMES = ["johnny", "victor", "willyfrog", "vnk"] as const;
const SOUL_SEALED = "- soul data cannot be shown here -";

/** Ficheros estáticos del sistema (no derivados del corpus). */
const STATIC_FILES: Record<string, string> = {
  "/etc/motd": MOTD,
  "/etc/salmorejo.conf": SALMOREJO_CONF,
  "/home/johnny/README": README,
  "/home/johnny/.bash_history": BASH_HISTORY,
  ...Object.fromEntries(SOUL_NAMES.map((n) => [`/souls/${n}`, SOUL_SEALED])),
};

/** Construye un VFS sobre un corpus de enlaces. El corpus se asume ya ordenado
 *  cronológicamente inverso (como lo entrega api.allLinks). `photos` es el
 *  manifiesto del easter egg (~/photos): nombres+ids, sin los bytes. */
export function createVfs(corpus: LinkItem[], photos: Fragment[] = []): Vfs {
  // Índices inmutables sobre el corpus original.
  const byId = new Map<string, LinkItem>();
  for (const l of corpus) byId.set(l.id, l);
  const overlay = new Map<string, Overlay>();
  // Overlay de edición de ficheros de TEXTO estáticos (motd, README…) — en RAM.
  // `vi`/`nano`/`edit` lo rellenan; F5 lo borra. Sólo para STATIC_FILES.
  const staticOverlay = new Map<string, string>();

  // Fotos de ~/photos: indexadas por su ruta canónica del VFS. Inmutable.
  const PHOTOS_DIR = "/home/johnny/photos";
  const photoByPath = new Map<string, Fragment>();
  const photoNames = [...photos].sort((a, b) => a.name.localeCompare(b.name));
  for (const p of photoNames) photoByPath.set(`${PHOTOS_DIR}/${p.name}`, p);
  const imageAt = (absPath: string): Fragment | null =>
    photoByPath.get(normalizePath(absPath)) ?? null;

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

  // Tablas de nombres legibles (slugs) derivadas del corpus VIVO (con overlay).
  // Cada artículo es /feed/<día>/<slug>.md, donde slug = título kebab-case. Si
  // dos títulos del mismo día colisionan, se desambigua con -2, -3… Se cachean y
  // se invalidan en rm/patch/reset (un título editado cambia su slug).
  interface SlugTables {
    childrenByDay: Map<string, string[]>; // día → ["<slug>.md", …] (orden corpus)
    pathToId: Map<string, string>; // /feed/<día>/<slug>.{md,json} → id
    slugToId: Map<string, string>; // <slug> (sin extensión) → id (primer match)
    idToPath: Map<string, string>; // id → /feed/<día>/<slug>.md
  }
  let tables: SlugTables | null = null;
  const invalidate = (): void => {
    tables = null;
  };
  const buildTables = (): SlugTables => {
    const childrenByDay = new Map<string, string[]>();
    const pathToId = new Map<string, string>();
    const slugToId = new Map<string, string>();
    const idToPath = new Map<string, string>();
    const byDay = new Map<string, LinkItem[]>();
    for (const l of corpus) {
      if (isRemoved(l.id)) continue;
      const arr = byDay.get(l.day) ?? [];
      arr.push(withPatch(l));
      byDay.set(l.day, arr);
    }
    for (const [day, links] of byDay) {
      const used = new Map<string, number>();
      const children: string[] = [];
      for (const link of links) {
        const baseSlug = slugify(link.title);
        const n = (used.get(baseSlug) ?? 0) + 1;
        used.set(baseSlug, n);
        const slug = n > 1 ? `${baseSlug}-${n}` : baseSlug;
        const dir = `/feed/${day}`;
        children.push(`${slug}.md`);
        pathToId.set(`${dir}/${slug}.md`, link.id);
        pathToId.set(`${dir}/${slug}.json`, link.id);
        if (!slugToId.has(slug)) slugToId.set(slug, link.id);
        idToPath.set(link.id, `${dir}/${slug}.md`);
      }
      childrenByDay.set(day, children);
    }
    return { childrenByDay, pathToId, slugToId, idToPath };
  };
  const getTables = (): SlugTables => (tables ??= buildTables());

  // resolveId: SOLO id crudo, slug pelado (sin barras) o prefijo de uuid. Las
  // RUTAS (con "/") van por idAtPath: nada de prepend mágico ni slug-en-cualquier-sitio.
  const resolveId = (idOrSlug: string): string | null => {
    if (idOrSlug.includes("/")) return null; // las rutas van por idAtPath
    if (byId.has(idOrSlug)) return idOrSlug; // id crudo
    const t = getTables();
    const stripped = idOrSlug.replace(/\.(json|md)$/i, "");
    const bySlug = t.slugToId.get(stripped);
    if (bySlug) return bySlug;
    if (byId.has(stripped)) return stripped;
    if (/^[0-9a-f-]{6,}$/i.test(stripped)) {
      for (const id of byId.keys()) if (id.startsWith(stripped)) return id;
    }
    return null;
  };

  // idAtPath: ESTRICTO. Sólo casa rutas que existen en pathToId. Acepta una ruta
  // absoluta del VFS (/feed/<día>/<slug>.{md,json}) o —si NO empieza por "/"— la
  // forma feed-relativa "<día>/<slug>.md" que transporta el ?display= de la URL.
  const idAtPath = (absPath: string): string | null => {
    const t = getTables();
    const norm = normalizePath(absPath);
    const direct = t.pathToId.get(norm);
    if (direct) return direct;
    if (!absPath.startsWith("/")) {
      return t.pathToId.get(normalizePath(`/feed/${absPath}`)) ?? null;
    }
    return null;
  };

  const pathOf = (id: string): string | null => getTables().idToPath.get(id) ?? null;

  // README generado de /feed: la chuleta de navegación para quien lo descubre.
  const feedReadme = (): string => {
    const days = [...getTables().childrenByDay.keys()].sort().reverse();
    const total = records().length;
    const sample = days[0] ?? "<día>";
    return [
      "NetFeed — el archivo, navegable como ficheros.",
      "",
      `${total} enlaces en ${days.length} días. Cada día es un directorio y cada`,
      "artículo un fichero con el título por nombre (nada de UUIDs ilegibles).",
      "",
      "Mirar:",
      "  ls /feed                 los días (YYYY-MM-DD), recientes primero",
      `  cd /feed/${sample}`,
      "  ls                       los artículos de ese día, por título",
      "  cat <titulo>.md          léelo (frontmatter + resumen)",
      "  cat <titulo>.json        el mismo artículo, en crudo (JSON)",
      "  cat /feed/all.md         índice plano de TODO el archivo (grep-eable)",
      "",
      "Jugar — TODO ocurre en RAM; un F5 lo restaura:",
      "  vi <titulo>.md           edítalo (cambia el título o el resumen)",
      "  rm <titulo>.md           bórralo de esta sesión",
      "  grep <texto>             búscalo en todo el archivo",
      "",
      "La URL de la página refleja lo que cargas:  ?display=/feed/<día>/<titulo>.md",
      "  display /etc/motd     visor de texto · display /feed     vuelve al índice",
      "Nada de esto toca el servidor. Eres johnny y esta sesión es tuya.",
    ].join("\n");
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
    if (norm === "/") return ["etc", "feed", "home", "souls"];
    if (norm === "/etc") return ["motd", "salmorejo.conf"];
    if (norm === "/souls") return [...SOUL_NAMES];
    if (norm === "/home") return ["johnny"];
    if (norm === "/home/johnny") return ["README", ".bash_history", "photos"];
    if (norm === PHOTOS_DIR) return photoNames.map((p) => p.name);
    if (norm === "/feed") {
      const days = [...getTables().childrenByDay.keys()].sort().reverse();
      return ["README", ...days, "all.md", "rss.xml"];
    }
    const dayMatch = norm.match(/^\/feed\/([^/]+)$/);
    if (dayMatch && dayMatch[1]) {
      const children = getTables().childrenByDay.get(dayMatch[1]);
      if (children) return children;
    }
    return null;
  };

  const isEditable = (absPath: string): boolean => {
    const norm = normalizePath(absPath);
    return STATIC_FILES[norm] !== undefined || staticOverlay.has(norm);
  };

  const readFile = (path: string): string | null => {
    const norm = normalizePath(path);
    // Edición en RAM de un fichero estático tiene prioridad sobre el original.
    const edited = staticOverlay.get(norm);
    if (edited !== undefined) return edited;
    const stat = STATIC_FILES[norm];
    if (stat !== undefined) return stat;
    // Una foto: NO se vuelca el binario. `cat` muestra una nota; `display` la pinta.
    const photo = photoByPath.get(norm);
    if (photo) {
      return [
        `<<datos binarios · imagen cifrada · ${photo.name} · ${photo.bytes} B>>`,
        `// transmitida como datagrama base64 — usa:  display ${norm}`,
      ].join("\n");
    }
    if (norm === "/feed/README") return feedReadme();
    if (norm === "/feed/all.md") {
      return records()
        .map((l, i) => `${String(i + 1).padStart(3, "0")}  ${l.day}  ${l.domain.padEnd(18)}  ${l.title}`)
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
    const id = idAtPath(norm);
    if (id) {
      const link = get(id);
      if (!link) return null;
      // .json → crudo; .md o sin extensión → markdown (el formato amable por defecto).
      if (norm.endsWith(".json")) return linkJson(link);
      return toMarkdown(id);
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
      const photo = photoByPath.get(normalizePath(path));
      if (photo) return { type: "file", size: photo.bytes };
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
    idAtPath,
    pathOf,
    imageAt,
    isEditable,
    writeText(absPath, content) {
      const norm = normalizePath(absPath);
      if (!isEditable(norm)) return false;
      staticOverlay.set(norm, content);
      return true;
    },
    get,
    rm(id) {
      if (!byId.has(id)) return false;
      const cur = overlay.get(id) ?? {};
      overlay.set(id, { ...cur, removed: true });
      invalidate();
      return true;
    },
    patch(id, fields) {
      if (!byId.has(id)) return false;
      const cur = overlay.get(id) ?? {};
      overlay.set(id, { ...cur, patch: { ...cur.patch, ...fields } });
      invalidate();
      return true;
    },
    toMarkdown,
    fromMarkdown,
    reset() {
      overlay.clear();
      staticOverlay.clear();
      invalidate();
    },
  };
}
