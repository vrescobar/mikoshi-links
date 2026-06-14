// Singleton de BD para el proceso del servidor. SQLite propio e INDEPENDIENTE
// del state.db de mikoshi — esta extensión jamás toca la BD de mikoshi.
//
// El esquema se aplica desde server/migrations/ vía migrate() al importar.
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { Database } from "bun:sqlite";
import { migrate } from "./src/persistence/migrate";

// En contenedor el estado vive bajo DATA_DIR (=/data, volumen del quadlet).
// DB_PATH explícito manda (tests, pruebas desechables, :memory:).
const DB_PATH = process.env.DB_PATH ?? join(process.env.DATA_DIR ?? "data", "links.sqlite");
if (DB_PATH !== ":memory:") mkdirSync(dirname(DB_PATH), { recursive: true });

export const db = new Database(DB_PATH, { create: true });

db.exec("PRAGMA journal_mode = WAL;");
db.exec("PRAGMA foreign_keys = ON;");

migrate(db);

export type Db = typeof db;
