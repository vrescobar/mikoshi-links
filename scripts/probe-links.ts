#!/usr/bin/env bun
/**
 * probe-links — diagnóstico LOCAL del runner del skill `links`.
 *
 * THROWAWAY: verifica a mano que el subprocess del skill
 * (mikoshi/skills/links/run.ts) habla bien con un mikoshi-links REAL en marcha.
 * No importa NADA de mikoshi (boundary): sólo inyecta el env que mikoshi pondría
 * y lanza run.ts con un envelope por stdin, igual que el runner de producción.
 *
 * Requisitos:
 *   - mikoshi-links escuchando (bun run dev:server o start) en MIKOSHI_LINKS_API_URL.
 *   - MIKOSHI_LINKS_ADMIN_KEY exportada (la misma que usa el servidor).
 *
 * Uso:
 *   MIKOSHI_LINKS_ADMIN_KEY=... bun scripts/probe-links.ts
 *
 * Ejercita list_tags → post_link → list_recent_links. Exit 0 si todas ok.
 */
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const RUNNER = resolve(__dirname, "../mikoshi/skills/links/run.ts");

const adminKey = process.env.MIKOSHI_LINKS_ADMIN_KEY;
if (!adminKey) {
  console.error("FATAL: exporta MIKOSHI_LINKS_ADMIN_KEY (la del servidor).");
  process.exit(2);
}
const apiUrl = process.env.MIKOSHI_LINKS_API_URL ?? "http://127.0.0.1:7100";

interface RunnerOutput {
  status: "succeeded" | "failed";
  output?: unknown;
  error?: string;
}

async function call(tool: string, input: Record<string, unknown>): Promise<RunnerOutput> {
  const proc = Bun.spawn(["bun", "run", RUNNER], {
    stdin: new TextEncoder().encode(JSON.stringify({ tool, input })),
    stdout: "pipe",
    stderr: "inherit",
    // Env MÍNIMO a propósito: espeja el `extendEnv:false` del runner de producción
    // (mikoshi inyecta sólo PATH + secretos declarados). Así el probe no enmascara
    // una fuga si el runner se refactorizara y heredara process.env por error.
    env: { PATH: process.env.PATH ?? "", MIKOSHI_LINKS_ADMIN_KEY: adminKey, MIKOSHI_LINKS_API_URL: apiUrl },
  });
  const out = await new Response(proc.stdout).text();
  await proc.exited;
  return JSON.parse(out.trim()) as RunnerOutput;
}

let failures = 0;
function report(tool: string, res: RunnerOutput): void {
  const mark = res.status === "succeeded" ? "✓" : "✗";
  console.log(`${mark} ${tool}: ${JSON.stringify(res.output ?? res.error)}`);
  if (res.status !== "succeeded") failures++;
}

console.log(`probe-links → ${apiUrl}\n`);
report("list_tags", await call("list_tags", {}));
report(
  "post_link",
  await call("post_link", {
    title: "probe — hello from probe-links",
    url: "https://example.com/probe",
    tags: [{ label: "probe", color: "#5eead4" }],
  }),
);
report("list_recent_links", await call("list_recent_links", {}));

console.log(`\n${failures === 0 ? "OK" : `${failures} fallo(s)`}`);
process.exit(failures === 0 ? 0 : 1);
