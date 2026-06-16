// kernel.ts — el motor de la shell: tokeniza, parsea pipelines y los ejecuta.
//
// Una línea se trocea en etapas separadas por `|`. Cada etapa recibe el STREAM
// tipado de la anterior y devuelve otro. La etapa final que no es un sink
// (`display`) se imprime en la consola. Sin dependencias de UI: testeable solo.
import type { Command, CmdCtx, Stream } from "./types";

/** Trocea una línea en tokens, respetando comillas y tratando `|` como token. */
export function lex(input: string): string[] {
  const tokens: string[] = [];
  let cur = "";
  let has = false;
  let quote: '"' | "'" | null = null;
  const flush = () => {
    if (has) {
      tokens.push(cur);
      cur = "";
      has = false;
    }
  };
  for (const ch of input) {
    if (quote) {
      if (ch === quote) quote = null;
      else cur += ch;
      has = true;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      has = true;
      continue;
    }
    if (ch === "|") {
      flush();
      tokens.push("|");
      continue;
    }
    if (ch === " " || ch === "\t") {
      flush();
      continue;
    }
    cur += ch;
    has = true;
  }
  flush();
  return tokens;
}

export interface ParsedStage {
  name: string;
  args: string[];
}

/** Parte una línea en etapas de pipeline. */
export function parsePipeline(input: string): ParsedStage[] {
  const tokens = lex(input.trim());
  const stages: ParsedStage[] = [];
  let cur: string[] = [];
  const flush = () => {
    if (cur.length) {
      const [name, ...args] = cur;
      stages.push({ name: name ?? "", args });
      cur = [];
    }
  };
  for (const t of tokens) {
    if (t === "|") flush();
    else cur.push(t);
  }
  flush();
  return stages;
}

export interface ParsedArgs {
  positionals: string[];
  flags: Record<string, string | true>;
}

/** Parsea flags estilo unix. Las flags booleanas (p. ej. `--chronological`) no
 *  consumen el siguiente token; el resto toma `--key value` o `--key=value`. */
export function parseArgs(args: string[], booleans: string[] = []): ParsedArgs {
  const positionals: string[] = [];
  const flags: Record<string, string | true> = {};
  const boolSet = new Set(booleans);
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    if (a === undefined) continue;
    if (a.startsWith("--")) {
      const body = a.slice(2);
      const eq = body.indexOf("=");
      if (eq >= 0) {
        flags[body.slice(0, eq)] = body.slice(eq + 1);
        continue;
      }
      const next = args[i + 1];
      if (!boolSet.has(body) && next !== undefined && !next.startsWith("-")) {
        flags[body] = next;
        i += 1;
      } else {
        flags[body] = true;
      }
    } else {
      positionals.push(a);
    }
  }
  return { positionals, flags };
}

function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export function findCommand(registry: Command[], name: string): Command | undefined {
  return registry.find((c) => c.name === name || c.aliases?.includes(name));
}

/** Ejecuta una línea completa (uno o varios comandos en pipeline). */
export async function runPipeline(
  input: string,
  ctx: CmdCtx,
  registry: Command[],
): Promise<void> {
  const stages = parsePipeline(input);
  if (!stages.length) return;
  let stream: Stream | null = null;
  for (const stage of stages) {
    const cmd = findCommand(registry, stage.name);
    if (!cmd) {
      ctx.print([
        `orden no encontrada: ${stage.name}`,
        "escribe 'help' para ver las órdenes",
      ]);
      return;
    }
    try {
      const out = await cmd.run(stage.args, stream, ctx);
      stream = out ?? null;
    } catch (e) {
      ctx.print([`${stage.name}: ${errMsg(e)}`]);
      return;
    }
  }
  // Cola del pipeline no consumida por un sink: el stdout de DATOS es la pantalla.
  // Un stream de registros/registro pinta el viewport (como haría `| display`);
  // un stream de texto va a la consola (cat, echo, help…).
  if (stream) {
    if (stream.kind === "records") {
      ctx.session.lastIndexRecords = stream.links;
      const pages = Math.max(1, Math.ceil(stream.links.length / ctx.session.pageSize));
      if (ctx.session.page >= pages) ctx.session.page = pages - 1;
      if (ctx.session.page < 0) ctx.session.page = 0;
      ctx.display({ view: "index", links: stream.links, page: ctx.session.page, tag: ctx.session.tag, query: ctx.session.query });
    } else if (stream.kind === "record") {
      ctx.display({ view: "article", link: stream.link });
    } else {
      ctx.print(stream.lines);
    }
  }
}
