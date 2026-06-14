/**
 * Skill `links` — shim del runner subprocess.
 *
 * Lee { tool, input, workspaceDir, caller } de stdin (JSON inyectado por
 * mikoshi) y escribe el resultado JSON en stdout. La lógica vive en ./lib.ts
 * (importable in-process por los tests).
 */
import { runLinks, type LinksEnvelope, type LinksResult } from "./lib";

function writeOutput(out: LinksResult): void {
  process.stdout.write(JSON.stringify(out) + "\n");
}

async function main(): Promise<void> {
  const chunks: Buffer[] = [];
  for await (const chunk of Bun.stdin.stream()) {
    chunks.push(Buffer.from(chunk));
  }
  let envelope: LinksEnvelope;
  try {
    envelope = JSON.parse(Buffer.concat(chunks).toString()) as LinksEnvelope;
  } catch {
    writeOutput({ status: "failed", error: "Invalid JSON envelope on stdin" });
    process.exit(0);
  }

  const result = await runLinks(envelope, {
    MIKOSHI_LINKS_ADMIN_KEY: process.env["MIKOSHI_LINKS_ADMIN_KEY"],
    MIKOSHI_LINKS_API_URL: process.env["MIKOSHI_LINKS_API_URL"],
  });
  writeOutput(result);
}

await main();
