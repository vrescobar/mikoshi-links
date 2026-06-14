// Runner de migraciones. Aplica los .sql de server/migrations/ en orden
// lexicográfico, una sola vez cada uno, registrando los aplicados en
// `_migrations`. Patrón tomado de ~/projects/mikoshi-tasks/server.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Database } from "bun:sqlite";

const MIGRATIONS_DIR = join(import.meta.dir, "..", "..", "migrations");

export function migrate(db: Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS _migrations (
      id         TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);

  const applied = new Set<string>(
    db
      .query<{ id: string }, []>("SELECT id FROM _migrations")
      .all()
      .map((r) => r.id),
  );

  const files = readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = readFileSync(join(MIGRATIONS_DIR, file), "utf8");
    // Cada migración se aplica de forma atómica: o entra entera (DDL + marca)
    // o no entra nada.
    const tx = db.transaction(() => {
      db.exec(sql);
      db.query("INSERT INTO _migrations (id, applied_at) VALUES (?, ?)").run(
        file,
        new Date().toISOString(),
      );
    });
    tx();
  }
}
