// Smoke test del bootstrap HTTP. Usa una BD en memoria para no tocar disco.
import { describe, expect, it } from "bun:test";
import { Database } from "bun:sqlite";
import { migrate } from "../src/persistence/migrate";
import { createApp } from "../src/http/app";

function freshDb() {
  const db = new Database(":memory:", { create: true });
  db.exec("PRAGMA foreign_keys = ON;");
  migrate(db);
  return db as unknown as import("../db").Db;
}

describe("health + boundary", () => {
  it("GET /api/health responde {ok:true}", async () => {
    const app = createApp({ db: freshDb() });
    const res = await app.request("/api/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it("la migración crea las tablas links/tags/link_tags", () => {
    const db = freshDb();
    const rows = db
      .query<{ name: string }, []>(
        "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name",
      )
      .all()
      .map((r) => r.name);
    expect(rows).toContain("links");
    expect(rows).toContain("tags");
    expect(rows).toContain("link_tags");
  });

  it("/api/admin/* responde 503 sin admin key (fail-closed)", async () => {
    const app = createApp({ db: freshDb() });
    const res = await app.request("/api/admin/tags");
    expect(res.status).toBe(503);
  });

  it("/api/admin/* responde 401 con Bearer incorrecto", async () => {
    const app = createApp({ db: freshDb(), adminKey: "secret" });
    const res = await app.request("/api/admin/tags", {
      headers: { authorization: "Bearer wrong" },
    });
    expect(res.status).toBe(401);
  });
});
