// Tests de las funciones puras del "OS" de NetFeed: tokenizer, parser de flags,
// VFS (incl. mutación en memoria) y el ejecutor de pipelines con un ctx falso.
// Corre con: bun test src/features/shell
import { test, expect, describe } from "bun:test";
import type { LinkItem, Tag } from "../../lib/api";
import type { CmdCtx, HostEffects, Session, ViewIntent } from "./types";
import { lex, parsePipeline, parseArgs, runPipeline } from "./kernel";
import { createVfs, resolvePath, normalizePath } from "./vfs";
import { COMMANDS, humanizeUptime } from "./commands";

/* ── fixtures ─────────────────────────────────────────────────────── */

function tag(label: string): Tag {
  return { id: `t-${label}`, label, color: "#fff", glyph: null };
}

function link(id: string, day: string, title: string, tags: string[]): LinkItem {
  return {
    id,
    title,
    url: `https://example.com/${id}`,
    domain: "example.com",
    day,
    summary: `resumen de ${title}`,
    tags: tags.map(tag),
  };
}

const CORPUS: LinkItem[] = [
  link("a1", "2026-06-10", "Rust async", ["tool", "rust"]),
  link("b2", "2026-06-09", "Video charla", ["video"]),
  link("c3", "2026-06-08", "Otra tool", ["tool"]),
  link("d4", "2026-06-07", "Sin tags", []),
];

interface TestHarness {
  ctx: CmdCtx;
  displays: ViewIntent[];
  prints: string[];
  effects: string[];
}

function harness(corpus: LinkItem[] = CORPUS): TestHarness {
  const displays: ViewIntent[] = [];
  const prints: string[] = [];
  const effects: string[] = [];
  const vfs = createVfs(corpus);
  const session: Session = {
    cwd: "/home/johnny",
    pageSize: 2,
    tag: null,
    page: 0,
    lastIndexRecords: [],
    history: [],
  };
  const fx: HostEffects = {
    setWave: (w) => effects.push(`setWave:${w}`),
    ping: () => effects.push("ping"),
    setCrt: (on) => effects.push(`setCrt:${on}`),
    reboot: () => effects.push("reboot"),
    soulkiller: () => effects.push("soulkiller"),
    openExternal: (url) => effects.push(`openExternal:${url}`),
    copyToClipboard: (t) => {
      effects.push(`copy:${t}`);
      return true;
    },
    openEditor: (id) => effects.push(`openEditor:${id}`),
  };
  const ctx: CmdCtx = {
    vfs,
    fx,
    session,
    display: (intent) => displays.push(intent),
    print: (lines) => prints.push(...lines),
    clearScreen: () => prints.push("<<clear>>"),
  };
  return { ctx, displays, prints, effects };
}

const run = (h: TestHarness, input: string) => runPipeline(input, h.ctx, COMMANDS);

/* ── tokenizer ────────────────────────────────────────────────────── */

describe("lex", () => {
  test("separa por espacios y trata | como token", () => {
    expect(lex("a b | c")).toEqual(["a", "b", "|", "c"]);
  });
  test("respeta comillas dobles", () => {
    expect(lex('filter "tool,video"')).toEqual(["filter", "tool,video"]);
  });
  test("comillas que contienen una tubería", () => {
    expect(lex('echo "a | b"')).toEqual(["echo", "a | b"]);
  });
});

describe("parsePipeline", () => {
  test("trocea etapas", () => {
    const stages = parsePipeline("article-index | filter --tag tool | display");
    expect(stages.map((s) => s.name)).toEqual(["article-index", "filter", "display"]);
    expect(stages[1]?.args).toEqual(["--tag", "tool"]);
  });
});

describe("parseArgs", () => {
  test("flags con valor y posicionales", () => {
    const { positionals, flags } = parseArgs(["--amount", "10", "/feed"]);
    expect(flags.amount).toBe("10");
    expect(positionals).toEqual(["/feed"]);
  });
  test("flags booleanas no consumen el siguiente token", () => {
    const { positionals, flags } = parseArgs(["--chronological", "/feed"], ["chronological"]);
    expect(flags.chronological).toBe(true);
    expect(positionals).toEqual(["/feed"]);
  });
  test("--key=value", () => {
    expect(parseArgs(["--tag=tool"]).flags.tag).toBe("tool");
  });
});

/* ── rutas ────────────────────────────────────────────────────────── */

describe("paths", () => {
  test("normalizePath colapsa barras", () => {
    expect(normalizePath("/feed//all/")).toBe("/feed/all");
  });
  test("resolvePath resuelve .. y relativos", () => {
    expect(resolvePath("/home/johnny", "../../etc/motd")).toBe("/etc/motd");
    expect(resolvePath("/feed", "all")).toBe("/feed/all");
  });
});

/* ── VFS ──────────────────────────────────────────────────────────── */

describe("vfs", () => {
  test("lista /feed con README + días + all.md + rss", () => {
    const { ctx } = harness();
    const ls = ctx.vfs.list("/feed");
    expect(ls).toContain("README");
    expect(ls).toContain("2026-06-10");
    expect(ls).toContain("all.md");
    expect(ls).toContain("rss.xml");
  });
  test("un día lista artículos por slug del título (no UUID)", () => {
    const { ctx } = harness();
    expect(ctx.vfs.list("/feed/2026-06-10")).toEqual(["rust-async.md"]);
  });
  test("pathOf da la ruta canónica /feed/<día>/<slug>.md", () => {
    const { ctx } = harness();
    expect(ctx.vfs.pathOf("a1")).toBe("/feed/2026-06-10/rust-async.md");
  });
  test("lee un fichero estático", () => {
    const { ctx } = harness();
    expect(ctx.vfs.read("/etc/motd")?.[0]).toContain("Netfeed");
  });
  test("resuelve id desde id, slug y rutas (absoluta / feed-relativa)", () => {
    const { ctx } = harness();
    expect(ctx.vfs.resolveId("a1")).toBe("a1"); // id crudo
    expect(ctx.vfs.resolveId("rust-async")).toBe("a1"); // slug suelto
    expect(ctx.vfs.resolveId("rust-async.md")).toBe("a1"); // slug con extensión
    expect(ctx.vfs.resolveId("/feed/2026-06-10/rust-async.json")).toBe("a1"); // ruta absoluta
    expect(ctx.vfs.resolveId("2026-06-10/rust-async.md")).toBe("a1"); // feed-relativa (?feed=)
    expect(ctx.vfs.resolveId("/feed/2026-06-10/a1.json")).toBe("a1"); // compat: id en la ruta
    expect(ctx.vfs.resolveId("nope")).toBeNull();
  });
  test("rm excluye del corpus vivo y F5 (reset) lo restaura", () => {
    const { ctx } = harness();
    expect(ctx.vfs.records()).toHaveLength(4);
    expect(ctx.vfs.rm("a1")).toBe(true);
    expect(ctx.vfs.records().map((l) => l.id)).not.toContain("a1");
    ctx.vfs.reset();
    expect(ctx.vfs.records()).toHaveLength(4);
  });
  test("patch aplica campos sin tocar el original", () => {
    const { ctx } = harness();
    ctx.vfs.patch("a1", { title: "EDITADO" });
    expect(ctx.vfs.get("a1")?.title).toBe("EDITADO");
  });
  test("markdown ida y vuelta", () => {
    const { ctx } = harness();
    const md = ctx.vfs.toMarkdown("a1");
    expect(md).toContain("title: Rust async");
    const fields = ctx.vfs.fromMarkdown((md ?? "").replace("Rust async", "Rust 2026"));
    expect(fields.title).toBe("Rust 2026");
  });
});

/* ── pipelines / comandos ─────────────────────────────────────────── */

describe("runPipeline", () => {
  test("article-index | display → índice con todo el corpus", async () => {
    const h = harness();
    await run(h, "article-index | display");
    const last = h.displays.at(-1);
    expect(last?.view).toBe("index");
    if (last?.view === "index") expect(last.links).toHaveLength(4);
  });

  test("filter --tag tool | display → sólo enlaces con ese tag", async () => {
    const h = harness();
    await run(h, "filter --tag tool | display");
    const last = h.displays.at(-1);
    if (last?.view === "index") {
      expect(last.links.map((l) => l.id).sort()).toEqual(["a1", "c3"]);
      expect(last.tag).toBe("tool");
    } else throw new Error("esperaba índice");
  });

  test('filters "tool,video" filtra por varios', async () => {
    const h = harness();
    await run(h, 'article-index | filters "tool,video" | display');
    const last = h.displays.at(-1);
    if (last?.view === "index") expect(last.links).toHaveLength(3);
    else throw new Error("esperaba índice");
  });

  test("article-loader <id> | display → ficha", async () => {
    const h = harness();
    await run(h, "article-loader a1 | display");
    const last = h.displays.at(-1);
    expect(last?.view).toBe("article");
    if (last?.view === "article") expect(last.link.id).toBe("a1");
  });

  test("grep encuentra por título", async () => {
    const h = harness();
    await run(h, "grep Rust | display");
    const last = h.displays.at(-1);
    if (last?.view === "index") expect(last.links[0]?.id).toBe("a1");
    else throw new Error("esperaba índice");
  });

  test("open --external dispara el efecto", async () => {
    const h = harness();
    await run(h, "open --external a1");
    expect(h.effects).toContain("openExternal:https://example.com/a1");
  });

  test("rm borra y repinta el índice sin el elemento", async () => {
    const h = harness();
    await run(h, "article-index | display"); // siembra lastIndexRecords
    await run(h, "rm a1");
    const last = h.displays.at(-1);
    if (last?.view === "index") expect(last.links.map((l) => l.id)).not.toContain("a1");
    else throw new Error("esperaba índice");
  });

  test("next/prev paginan sobre lastIndexRecords", async () => {
    const h = harness();
    await run(h, "article-index | display"); // pageSize 2 → 2 páginas
    await run(h, "next");
    expect(h.ctx.session.page).toBe(1);
    await run(h, "next"); // clamp
    expect(h.ctx.session.page).toBe(1);
    await run(h, "prev");
    expect(h.ctx.session.page).toBe(0);
  });

  test("cat /etc/salmorejo.conf imprime a la consola", async () => {
    const h = harness();
    await run(h, "cat /etc/salmorejo.conf");
    expect(h.prints.join("\n")).toContain("salmorejo");
  });

  test("orden desconocida → error estilo unix", async () => {
    const h = harness();
    await run(h, "frobnicate");
    expect(h.prints.join("\n")).toContain("orden no encontrada");
  });

  test("vi abre el editor", async () => {
    const h = harness();
    await run(h, "vi a1");
    expect(h.effects).toContain("openEditor:a1");
  });
});

describe("filesystem por comandos", () => {
  test("cd cambia cwd y pwd lo refleja", async () => {
    const h = harness();
    await run(h, "cd /feed");
    expect(h.ctx.session.cwd).toBe("/feed");
    await run(h, "pwd");
    expect(h.prints).toContain("/feed");
  });
  test("stat de un directorio", async () => {
    const h = harness();
    await run(h, "stat /feed");
    expect(h.prints.join("\n")).toContain("directorio");
  });
  test("tree lista el árbol", async () => {
    const h = harness();
    await run(h, "tree /");
    expect(h.prints.join("\n")).toContain("etc");
  });
  test("cd entra en un día y cd .. sube", async () => {
    const h = harness();
    await run(h, "cd /feed/2026-06-10");
    expect(h.ctx.session.cwd).toBe("/feed/2026-06-10");
    await run(h, "ls");
    expect(h.prints.join("\n")).toContain("rust-async.md");
    await run(h, "cd ..");
    expect(h.ctx.session.cwd).toBe("/feed");
  });
  test("cd a un fichero da 'No es un directorio'", async () => {
    const h = harness();
    await run(h, "cd /etc/motd");
    expect(h.prints.join("\n")).toContain("No es un directorio");
    expect(h.ctx.session.cwd).toBe("/home/johnny");
  });
  test("cd a ruta inexistente da 'No existe'", async () => {
    const h = harness();
    await run(h, "cd /nope");
    expect(h.prints.join("\n")).toContain("No existe");
  });
  test("cd y cd ~ vuelven al home", async () => {
    const h = harness();
    await run(h, "cd /");
    expect(h.ctx.session.cwd).toBe("/");
    await run(h, "cd");
    expect(h.ctx.session.cwd).toBe("/home/johnny");
    await run(h, "cd /etc");
    await run(h, "cd ~");
    expect(h.ctx.session.cwd).toBe("/home/johnny");
  });
});

describe("transformaciones de stream", () => {
  test("head corta el índice", async () => {
    const h = harness();
    await run(h, "article-index | head 2 | display");
    const last = h.displays.at(-1);
    if (last?.view === "index") expect(last.links).toHaveLength(2);
    else throw new Error("esperaba índice");
  });
  test("sort ordena por día ascendente", async () => {
    const h = harness();
    await run(h, "article-index | sort | display");
    const last = h.displays.at(-1);
    if (last?.view === "index") expect(last.links[0]?.id).toBe("d4");
    else throw new Error("esperaba índice");
  });
  test("unfilter limpia el tag", async () => {
    const h = harness();
    await run(h, "filter --tag tool | display");
    await run(h, "unfilter");
    const last = h.displays.at(-1);
    if (last?.view === "index") {
      expect(last.tag).toBeNull();
      expect(last.links).toHaveLength(4);
    } else throw new Error("esperaba índice");
  });
});

describe("acciones de efectos", () => {
  test("link copia el permalink", async () => {
    const h = harness();
    await run(h, "link a1");
    expect(h.effects.some((e) => e.startsWith("copy:"))).toBe(true);
  });
  test("xclip copia texto al portapapeles", async () => {
    const h = harness();
    await run(h, 'xclip "hola mundo"');
    expect(h.effects).toContain("copy:hola mundo");
  });
  test("cat … | xclip copia la salida", async () => {
    const h = harness();
    await run(h, "cat /etc/motd | xclip");
    expect(h.effects.some((e) => e.startsWith("copy:") && e.includes("Netfeed"))).toBe(true);
  });
  test("links abre una URL externa", async () => {
    const h = harness();
    await run(h, 'links "https://foo.bar/x"');
    expect(h.effects).toContain("openExternal:https://foo.bar/x");
  });
  test("links acepta un id del archivo y abre su URL", async () => {
    const h = harness();
    await run(h, "links a1");
    expect(h.effects).toContain("openExternal:https://example.com/a1");
  });
  test("reboot y soulkiller disparan sus efectos", async () => {
    const h = harness();
    await run(h, "reboot");
    await run(h, "soulkiller");
    expect(h.effects).toContain("reboot");
    expect(h.effects).toContain("soulkiller");
  });
});

describe("edición en memoria (vi/nano/edit)", () => {
  test("guardar el markdown editado parchea el corpus vivo", () => {
    const { ctx } = harness();
    const md = (ctx.vfs.toMarkdown("a1") ?? "").replace("Rust async", "Rust EDIT");
    ctx.vfs.patch("a1", ctx.vfs.fromMarkdown(md));
    expect(ctx.vfs.get("a1")?.title).toBe("Rust EDIT");
    // y se ve en el índice
    expect(ctx.vfs.records().find((l) => l.id === "a1")?.title).toBe("Rust EDIT");
  });
  test("reset (F5) descarta la edición", () => {
    const { ctx } = harness();
    ctx.vfs.patch("a1", { title: "TEMP" });
    ctx.vfs.reset();
    expect(ctx.vfs.get("a1")?.title).toBe("Rust async");
  });
});

describe("humanizeUptime", () => {
  test("días y horas", () => {
    expect(humanizeUptime(3 * 86400000 + 4 * 3600000)).toBe("3 días, 4 h");
  });
});
