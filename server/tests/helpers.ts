// Utilidades comunes a los tests del backend: BD en memoria migrada + app Hono.
import { Database } from "bun:sqlite";
import { migrate } from "../src/persistence/migrate";
import { createApp } from "../src/http/app";
import type { Db } from "../db";

export function freshDb(): Db {
  const db = new Database(":memory:", { create: true });
  db.exec("PRAGMA foreign_keys = ON;");
  migrate(db);
  return db as unknown as Db;
}

export const ADMIN_KEY = "test-admin-key";

/** App con admin habilitada y la cabecera Bearer correspondiente. */
export function adminApp() {
  const db = freshDb();
  const app = createApp({ db, adminKey: ADMIN_KEY });
  const auth = { authorization: `Bearer ${ADMIN_KEY}`, "content-type": "application/json" };
  return { db, app, auth };
}
