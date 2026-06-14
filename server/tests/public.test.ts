// Épica B — API pública de lectura: días, feed por día (tags sin N+1) y tags.
import { describe, expect, it } from "bun:test";
import { adminApp } from "./helpers";

type App = ReturnType<typeof adminApp>["app"];

async function seed(app: App, auth: Record<string, string>) {
  // Dos días con noticias; el más reciente con tags y sort_rank fuera de orden.
  await app.request("/api/admin/links", {
    method: "POST",
    headers: auth,
    body: JSON.stringify({
      title: "viejo",
      url: "https://a.test/old",
      day: "2026-06-01",
    }),
  });
  await app.request("/api/admin/links", {
    method: "POST",
    headers: auth,
    body: JSON.stringify({
      title: "segundo",
      url: "https://b.test/2",
      day: "2026-06-10",
      sortRank: 2,
      tags: [{ label: "AI", color: "#5eead4" }],
    }),
  });
  await app.request("/api/admin/links", {
    method: "POST",
    headers: auth,
    body: JSON.stringify({
      title: "primero",
      url: "https://b.test/1",
      day: "2026-06-10",
      sortRank: 1,
      tags: [{ label: "AI" }, { label: "Rust", color: "#ff5a72" }],
    }),
  });
}

describe("GET /api/days", () => {
  it("devuelve días distintos descendente", async () => {
    const { app, auth } = adminApp();
    await seed(app, auth);
    const res = await app.request("/api/days");
    expect(res.status).toBe(200);
    expect((await res.json()) as { days: string[] }).toEqual({ days: ["2026-06-10", "2026-06-01"] });
  });
});

describe("GET /api/links", () => {
  it("sin day → día más reciente, ordenado por sort_rank, tags resueltos", async () => {
    const { app, auth } = adminApp();
    await seed(app, auth);
    const res = await app.request("/api/links");
    const feed = (await res.json()) as {
      day: string;
      links: { title: string; tags: { label: string }[] }[];
    };
    expect(feed.day).toBe("2026-06-10");
    expect(feed.links.map((l) => l.title)).toEqual(["primero", "segundo"]);
    // primero tiene 2 tags resueltos (sin N+1)
    expect(feed.links[0]!.tags.map((t) => t.label).sort()).toEqual(["AI", "Rust"]);
  });

  it("con day explícito devuelve ese día", async () => {
    const { app, auth } = adminApp();
    await seed(app, auth);
    const res = await app.request("/api/links?day=2026-06-01");
    const feed = (await res.json()) as { day: string; links: unknown[] };
    expect(feed.day).toBe("2026-06-01");
    expect(feed.links).toHaveLength(1);
  });

  it("BD vacía → { day: null, links: [] }", async () => {
    const { app } = adminApp();
    const res = await app.request("/api/links");
    expect((await res.json()) as unknown).toEqual({ day: null, links: [] });
  });
});

describe("GET /api/links/all", () => {
  it("devuelve TODAS las noticias de todos los días (búsqueda global)", async () => {
    const { app, auth } = adminApp();
    await seed(app, auth);
    const res = await app.request("/api/links/all");
    expect(res.status).toBe(200);
    const { links } = (await res.json()) as { links: { title: string; day: string }[] };
    expect(links).toHaveLength(3);
    // Cubre los dos días (no sólo el más reciente).
    expect([...new Set(links.map((l) => l.day))].sort()).toEqual(["2026-06-01", "2026-06-10"]);
    expect(links.map((l) => l.title).sort()).toEqual(["primero", "segundo", "viejo"]);
  });
});

describe("GET /api/stats", () => {
  it("devuelve total de links y días distintos", async () => {
    const { app, auth } = adminApp();
    await seed(app, auth);
    const res = await app.request("/api/stats");
    expect(res.status).toBe(200);
    expect((await res.json()) as { links: number; days: number }).toEqual({ links: 3, days: 2 });
  });

  it("BD vacía → ceros", async () => {
    const { app } = adminApp();
    const res = await app.request("/api/stats");
    expect((await res.json()) as unknown).toEqual({ links: 0, days: 0 });
  });
});

describe("GET /api/tags", () => {
  it("devuelve todos los tags con color", async () => {
    const { app, auth } = adminApp();
    await seed(app, auth);
    const res = await app.request("/api/tags");
    const { tags } = (await res.json()) as { tags: { label: string; color: string }[] };
    expect(tags.map((t) => t.label)).toEqual(["AI", "Rust"]); // orden por label
    expect(tags.find((t) => t.label === "Rust")?.color).toBe("#ff5a72");
  });
});
