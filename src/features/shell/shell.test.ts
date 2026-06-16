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
    query: null,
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
    openEditor: (t) => effects.push(`openEditor:${t.kind === "article" ? t.id : t.path}`),
    setAccent: (hex) => effects.push(`setAccent:${hex ?? "reset"}`),
    setFx: (on) => effects.push(`setFx:${on}`),
  };
  const ctx: CmdCtx = {
    vfs,
    fx,
    session,
    display: (intent) => displays.push(intent),
    print: (lines) => prints.push(...lines),
    clearScreen: () => prints.push("<<clear>>"),
    requestAuth: (c) => effects.push(`requestAuth:${c.program}`),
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
  test("resolveId: SOLO id crudo / slug pelado / prefijo uuid (sin barras)", () => {
    const { ctx } = harness();
    expect(ctx.vfs.resolveId("a1")).toBe("a1"); // id crudo
    expect(ctx.vfs.resolveId("rust-async")).toBe("a1"); // slug suelto
    expect(ctx.vfs.resolveId("rust-async.md")).toBe("a1"); // slug con extensión
    expect(ctx.vfs.resolveId("nope")).toBeNull();
    // las RUTAS (con "/") NO se resuelven por aquí: van por idAtPath.
    expect(ctx.vfs.resolveId("/feed/2026-06-10/rust-async.json")).toBeNull();
    expect(ctx.vfs.resolveId("2026-06-10/rust-async.md")).toBeNull();
  });
  test("idAtPath: ESTRICTO por ruta (absoluta del VFS o feed-relativa)", () => {
    const { ctx } = harness();
    expect(ctx.vfs.idAtPath("/feed/2026-06-10/rust-async.json")).toBe("a1"); // absoluta .json
    expect(ctx.vfs.idAtPath("/feed/2026-06-10/rust-async.md")).toBe("a1"); // absoluta .md
    expect(ctx.vfs.idAtPath("2026-06-10/rust-async.md")).toBe("a1"); // feed-relativa (?feed=)
    expect(ctx.vfs.idAtPath("/2026-06-10/rust-async.md")).toBeNull(); // sin /feed → NO existe
    expect(ctx.vfs.idAtPath("/feed/2026-06-10/nope.md")).toBeNull();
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

  // T-NEW-1: invariante SIN HUECOS. Todo lo que tree('/') lista debe existir:
  // cada fichero read()≠null && stat==='file'; cada dir es navegable.
  test("invariante sin huecos: cada nodo de tree('/') es resoluble", () => {
    const { ctx } = harness();
    const seen = new Set<string>();
    const walk = (dir: string) => {
      for (const child of ctx.vfs.list(dir)) {
        // `ls` sobre un fichero devuelve su ruta normalizada; sobre un dir, nombres.
        const full = child.startsWith("/") ? child : normalizePath(`${dir}/${child}`);
        if (seen.has(full)) continue;
        seen.add(full);
        const st = ctx.vfs.stat(full);
        expect(st).not.toBeNull();
        if (st?.type === "dir") {
          walk(full);
        } else {
          expect(ctx.vfs.read(full)).not.toBeNull();
        }
      }
    };
    walk("/");
    // y el fichero de ~ que ls lista es leíble (era el hueco "history").
    expect(seen.has("/home/johnny/.bash_history")).toBe(true);
    expect(ctx.vfs.read("/home/johnny/.bash_history")).not.toBeNull();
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

// ── repros del usuario: VFS sandbox Unix-fiel (resolución estricta de rutas) ──
describe("vfs sandbox unix-fiel (repros)", () => {
  // T-NEW-2: ls de una ruta inexistente (sin /feed) → error, no eco silencioso.
  test("ls /2026-06-10/<slug>.md (sin /feed) → 'No existe'", async () => {
    const h = harness();
    await run(h, "ls /2026-06-10/rust-async.md");
    expect(h.prints.join("\n")).toContain("No existe");
  });

  // T-NEW-3: ls de un fichero real → su nombre; ls de un dir → sus hijos.
  test("ls de fichero real → su ruta; ls de día → contiene el slug", async () => {
    const h = harness();
    await run(h, "ls /feed/2026-06-10/rust-async.md");
    expect(h.prints.join("\n")).toContain("rust-async.md");
    const h2 = harness();
    await run(h2, "ls /feed/2026-06-10");
    expect(h2.prints.join("\n")).toContain("rust-async.md");
  });

  // T-NEW-4: cat del fichero de ~ que ls lista (antes era el hueco "history").
  test("cat /home/johnny/.bash_history → contenido (no 'No existe')", async () => {
    const h = harness();
    await run(h, "cat /home/johnny/.bash_history");
    const out = h.prints.join("\n");
    expect(out).not.toContain("No existe");
    expect(out).toContain("soulkiller");
  });

  // T-NEW-5: resolución estricta de cat por ruta.
  test("cat por ruta: mala → 'No existe'; buena → el contenido", async () => {
    const h = harness();
    await run(h, "cat /ruta/mala/rust-async.md");
    expect(h.prints.join("\n")).toContain("No existe");
    const h2 = harness();
    await run(h2, "cat /feed/2026-06-10/rust-async.md");
    expect(h2.prints.join("\n")).toContain("Rust async");
  });

  // T-NEW-6: vi por ruta y por slug → openEditor(id).
  test("vi por ruta y por slug abre el editor del mismo artículo", async () => {
    const h = harness();
    await run(h, "vi /feed/2026-06-10/rust-async.md");
    expect(h.effects).toContain("openEditor:a1");
    const h2 = harness();
    await run(h2, "vi rust-async");
    expect(h2.effects).toContain("openEditor:a1");
  });

  // T-NEW-7: rm por ruta y por slug elimina el artículo.
  test("rm por ruta y por slug elimina el artículo", async () => {
    const h = harness();
    await run(h, "rm /feed/2026-06-10/rust-async.md");
    expect(h.ctx.vfs.records().map((l) => l.id)).not.toContain("a1");
    const h2 = harness();
    await run(h2, "rm rust-async");
    expect(h2.ctx.vfs.records().map((l) => l.id)).not.toContain("a1");
  });

  // T-NEW-8: display por ruta → 1 ficha (view:article).
  test("display /feed/<día>/<slug>.md → ficha del artículo", async () => {
    const h = harness();
    await run(h, "display /feed/2026-06-10/rust-async.md");
    const last = h.displays.at(-1);
    expect(last?.view).toBe("article");
    if (last?.view === "article") expect(last.link.id).toBe("a1");
  });

  // T-NEW-9: open | display y open solo → ficha (sin doble pintado conceptual).
  test("open <ruta> | display → ficha; open <ruta> solo → ficha", async () => {
    const h = harness();
    await run(h, "open /feed/2026-06-10/rust-async.md | display");
    let last = h.displays.at(-1);
    expect(last?.view).toBe("article");
    if (last?.view === "article") expect(last.link.id).toBe("a1");
    const h2 = harness();
    await run(h2, "open /feed/2026-06-10/rust-async.md");
    expect(h2.displays).toHaveLength(1); // el tail pinta UNA sola ficha
    last = h2.displays.at(-1);
    expect(last?.view).toBe("article");
  });

  // T-NEW-10: regla TAIL=pantalla. stdout de datos final pinta el viewport.
  test("tail rule: article-loader <ruta> solo → ficha; grep solo → índice", async () => {
    const h = harness();
    await run(h, "article-loader /feed/2026-06-10/rust-async.md");
    expect(h.displays.at(-1)?.view).toBe("article");
    const h2 = harness();
    await run(h2, "grep Rust");
    expect(h2.displays.at(-1)?.view).toBe("index");
  });

  // T-NEW-10b: article-loader con ruta feed-relativa (la del ?feed=).
  test("article-loader '<día>/<slug>.md' (feed-relativa) → ficha", async () => {
    const h = harness();
    await run(h, 'article-loader "2026-06-10/rust-async.md"');
    expect(h.displays.at(-1)?.view).toBe("article");
  });

  // T-NEW-12: cwd-relativo. Desde /feed/<día>, los nombres pelados resuelven.
  test("desde /feed/<día>: cat/vi/rm <slug>.md funcionan (cwd-relativo)", async () => {
    const h = harness();
    h.ctx.session.cwd = "/feed/2026-06-10";
    await run(h, "cat rust-async.md");
    expect(h.prints.join("\n")).toContain("Rust async");
    await run(h, "vi rust-async.md");
    expect(h.effects).toContain("openEditor:a1");
    await run(h, "rm rust-async.md");
    expect(h.ctx.vfs.records().map((l) => l.id)).not.toContain("a1");
  });
});

describe("display carga SIEMPRE algo en el CRT", () => {
  // Un fichero que no es feed ni ficha → visor de texto genérico (view:text).
  test("display /etc/motd → visor de texto (no consola)", async () => {
    const h = harness();
    await run(h, "display /etc/motd");
    const last = h.displays.at(-1);
    expect(last?.view).toBe("text");
    if (last?.view === "text") {
      expect(last.path).toBe("/etc/motd");
      expect(last.lines.join("\n")).toContain("Netfeed");
    }
    // No debe imprimirse a la consola: se carga en el CRT.
    expect(h.prints.join("\n")).not.toContain("Netfeed");
  });

  test("display all.md (desde /feed) → visor de texto", async () => {
    const h = harness();
    h.ctx.session.cwd = "/feed";
    await run(h, "display all.md");
    expect(h.displays.at(-1)?.view).toBe("text");
  });

  // Un directorio del feed → el índice (feed).
  test("display /feed → índice con todo el corpus", async () => {
    const h = harness();
    await run(h, "display /feed");
    const last = h.displays.at(-1);
    expect(last?.view).toBe("index");
    if (last?.view === "index") expect(last.links).toHaveLength(CORPUS.length);
  });

  test("display /feed/<día> → índice sólo de ese día", async () => {
    const h = harness();
    await run(h, "display /feed/2026-06-10");
    const last = h.displays.at(-1);
    expect(last?.view).toBe("index");
    if (last?.view === "index") {
      expect(last.links.every((l) => l.day === "2026-06-10")).toBe(true);
    }
  });

  test("display <ruta inexistente> → SIGNAL LOST en el CRT (no error de consola)", async () => {
    const h = harness();
    await run(h, "display /no/existe.txt");
    expect(h.displays.at(-1)?.view).toBe("signal-lost");
    expect(h.prints.join("\n")).not.toContain("No existe");
  });
});

describe("fotos (~/photos) — easter egg cifrado", () => {
  const PHOTOS = [
    { id: "deadbeefcafe0001", name: "img01.png", bytes: 26182 },
    { id: "deadbeefcafe0002", name: "img07.png", bytes: 29995 },
  ];
  const withPhotos = () => {
    const displays: ViewIntent[] = [];
    const prints: string[] = [];
    const effects: string[] = [];
    const vfs = createVfs(CORPUS, PHOTOS);
    const session: Session = {
      cwd: "/home/johnny", pageSize: 2, tag: null, query: null, page: 0, lastIndexRecords: [], history: [],
    };
    const fx: HostEffects = {
      setWave: () => {}, ping: () => {}, setCrt: () => {}, reboot: () => {}, soulkiller: () => {},
      openExternal: () => {}, copyToClipboard: () => true, openEditor: () => {}, setAccent: () => {},
      setFx: () => {},
    };
    const ctx: CmdCtx = {
      vfs, fx, session,
      display: (i) => displays.push(i),
      print: (l) => prints.push(...l),
      clearScreen: () => {},
      requestAuth: () => {},
    };
    return { ctx, displays, prints, effects };
  };

  test("ls ~/photos lista las fotos; ~ incluye 'photos'", async () => {
    const h = withPhotos();
    await runPipeline("ls /home/johnny", h.ctx, COMMANDS);
    expect(h.prints.join("\n")).toContain("photos");
    h.prints.length = 0;
    await runPipeline("ls /home/johnny/photos", h.ctx, COMMANDS);
    expect(h.prints.join("\n")).toContain("img01.png");
    expect(h.prints.join("\n")).toContain("img07.png");
  });

  test("cat de una foto NO vuelca binario (nota + bytes); stat da los bytes reales", async () => {
    const h = withPhotos();
    await runPipeline("cat /home/johnny/photos/img01.png", h.ctx, COMMANDS);
    const out = h.prints.join("\n");
    expect(out).toContain("imagen cifrada");
    expect(out).toContain("26182");
    expect(h.ctx.vfs.stat("/home/johnny/photos/img01.png")).toEqual({ type: "file", size: 26182 });
  });

  test("display de una foto → view:image con su fragmentId", async () => {
    const h = withPhotos();
    await runPipeline("display /home/johnny/photos/img07.png", h.ctx, COMMANDS);
    const last = h.displays.at(-1);
    expect(last?.view).toBe("image");
    if (last?.view === "image") {
      expect(last.name).toBe("img07.png");
      expect(last.fragmentId).toBe("deadbeefcafe0002");
    }
  });

  test("imageAt resuelve sólo rutas de foto exactas", () => {
    const vfs = createVfs(CORPUS, PHOTOS);
    expect(vfs.imageAt("/home/johnny/photos/img01.png")?.id).toBe("deadbeefcafe0001");
    expect(vfs.imageAt("/home/johnny/photos/nope.png")).toBeNull();
    expect(vfs.imageAt("/etc/motd")).toBeNull();
  });
});

describe("uname / sudo / su", () => {
  test("uname imprime el kernel Arasaka; -a la identificación completa", async () => {
    const h = harness();
    await run(h, "uname");
    expect(h.prints.join("\n")).toBe("Arasaka 2.0.77-soulkiller-arasaka");
    const h2 = harness();
    await run(h2, "uname -a");
    expect(h2.prints.join("\n")).toContain("Arasaka mikoshi");
    expect(h2.prints.join("\n")).toContain("aarch64");
  });

  test("sudo y su piden contraseña (requestAuth), nunca ejecutan", async () => {
    const h = harness();
    await run(h, "sudo rm -rf /");
    expect(h.effects).toContain("requestAuth:sudo");
    const h2 = harness();
    await run(h2, "su root");
    expect(h2.effects).toContain("requestAuth:su");
  });
});

describe("robustez de paths (display / vi / errores claros)", () => {
  test("vi de un fichero de texto editable (README) abre el editor por ruta", async () => {
    const h = harness();
    await run(h, "vi /home/johnny/README");
    expect(h.effects).toContain("openEditor:/home/johnny/README");
  });
  test("vi de un artículo abre el editor por id", async () => {
    const h = harness();
    await run(h, "vi a1");
    expect(h.effects).toContain("openEditor:a1");
  });
  test("vi de un directorio / inexistente → error claro, sin abrir editor", async () => {
    const h = harness();
    await run(h, "vi /feed");
    expect(h.prints.join("\n")).toContain("es un directorio");
    await run(h, "vi /no/existe.md");
    expect(h.prints.join("\n")).toContain("no existe");
    expect(h.effects.filter((e) => e.startsWith("openEditor"))).toHaveLength(0);
  });
  test("vi de un fichero generado (/feed/all.md) → sólo lectura", async () => {
    const h = harness();
    await run(h, "vi /feed/all.md");
    expect(h.prints.join("\n")).toContain("sólo lectura");
  });
  test("display de un directorio NORMAL → aviso en consola + SIGNAL LOST", async () => {
    const h = harness();
    await run(h, "display /home/johnny");
    expect(h.prints.join("\n")).toContain("es un directorio");
    expect(h.displays.at(-1)?.view).toBe("signal-lost");
  });
  test("display /feed sigue mostrando el índice (no es un dir normal)", async () => {
    const h = harness();
    await run(h, "display /feed");
    expect(h.displays.at(-1)?.view).toBe("index");
  });
  test("editar un fichero estático persiste en RAM (writeText/read)", () => {
    const { ctx } = harness();
    expect(ctx.vfs.isEditable("/etc/motd")).toBe(true);
    expect(ctx.vfs.isEditable("/feed/all.md")).toBe(false);
    expect(ctx.vfs.writeText("/etc/motd", "nuevo motd")).toBe(true);
    expect(ctx.vfs.read("/etc/motd")).toEqual(["nuevo motd"]);
    ctx.vfs.reset();
    expect(ctx.vfs.read("/etc/motd")?.join("\n")).toContain("Netfeed");
  });
});

describe("búsqueda como eje de vista (query en la URL)", () => {
  test("search registra la query en el índice y limpia el tag", async () => {
    const h = harness();
    await run(h, "filter --tag tool | display"); // deja un tag activo
    await run(h, "search Rust");
    const last = h.displays.at(-1);
    expect(last?.view).toBe("index");
    if (last?.view === "index") {
      expect(last.query).toBe("Rust");
      expect(last.tag).toBeNull(); // buscar limpia el tag (eje propio)
    }
    expect(h.ctx.session.query).toBe("Rust");
  });

  test("filter / unfilter / article-index limpian la query", async () => {
    const h = harness();
    await run(h, "search Rust");
    expect(h.ctx.session.query).toBe("Rust");
    await run(h, "filter --tag tool | display");
    expect(h.ctx.session.query).toBeNull();
    await run(h, "search Rust");
    await run(h, "unfilter");
    expect(h.ctx.session.query).toBeNull();
    await run(h, "search Rust");
    await run(h, "article-index | display");
    expect(h.ctx.session.query).toBeNull();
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
  test("link <id> | xclip copia el permalink (?display=…)", async () => {
    const h = harness();
    await run(h, "link a1 | xclip");
    const copy = h.effects.find((e) => e.startsWith("copy:"));
    expect(copy).toBeDefined();
    expect(copy).toContain("?display=");
    expect(copy).toContain("rust-async.md");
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
  test("theme cambia el acento; reset lo restaura; desconocido avisa", async () => {
    const h = harness();
    await run(h, "theme ambar");
    expect(h.effects).toContain("setAccent:#ffb000");
    await run(h, "theme reset");
    expect(h.effects).toContain("setAccent:reset");
    await run(h, "theme morado");
    expect(h.prints.join("\n")).toContain("color desconocido");
  });
  test("fx on|off conmuta los efectos; sin arg muestra el uso", async () => {
    const h = harness();
    await run(h, "fx off");
    expect(h.effects).toContain("setFx:false");
    await run(h, "fx on");
    expect(h.effects).toContain("setFx:true");
    await run(h, "fx");
    expect(h.prints.join("\n")).toContain("uso: fx");
  });
  test("reboot y soulkiller disparan sus efectos", async () => {
    const h = harness();
    await run(h, "reboot");
    await run(h, "soulkiller");
    expect(h.effects).toContain("reboot");
    expect(h.effects).toContain("soulkiller");
  });
  test("reboot vuelve a ~, limpia consola, sin tag/página y deja el índice", async () => {
    const h = harness();
    // ensucia el estado: otro cwd, un tag, una página, salida en consola.
    h.ctx.session.cwd = "/feed/2026-06-10";
    h.ctx.session.tag = "tool";
    h.ctx.session.page = 1;
    await run(h, "uname"); // deja una línea en consola
    expect(h.prints.length).toBeGreaterThan(0);
    await run(h, "reboot");
    expect(h.ctx.session.cwd).toBe("/home/johnny");
    expect(h.ctx.session.tag).toBeNull();
    expect(h.ctx.session.page).toBe(0);
    expect(h.prints).toContain("<<clear>>"); // limpió la consola
    expect(h.displays.at(-1)?.view).toBe("index"); // índice cargado (URL → raíz)
    expect(h.effects).toContain("reboot");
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
