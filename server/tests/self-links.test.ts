// El feed NO se lista a sí mismo: los enlaces cuyo dominio == PUBLIC_BASE_URL
// (el heartbeat que mikoshi autopublica cada día) se OCULTAN en toda lectura
// —feed del día, /api/links/all, /api/days, /api/stats y el RSS— sin borrarlos.
// Es no-destructivo y no-op cuando PUBLIC_BASE_URL no está definida.
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { adminApp } from "./helpers";

const SELF_URL = "https://netfeed.salmorejoperfecto.com/";
const SELF_LINK = "https://netfeed.salmorejoperfecto.com/feed/2026-06-22/x.md";

function post(app: ReturnType<typeof adminApp>["app"], auth: Record<string, string>, body: unknown) {
  return app.request("/api/admin/links", { method: "POST", headers: auth, body: JSON.stringify(body) });
}

describe("exclusión del dominio propio (PUBLIC_BASE_URL definida)", () => {
  const prev = process.env.PUBLIC_BASE_URL;
  beforeAll(() => {
    process.env.PUBLIC_BASE_URL = SELF_URL;
  });
  afterAll(() => {
    if (prev === undefined) delete process.env.PUBLIC_BASE_URL;
    else process.env.PUBLIC_BASE_URL = prev;
  });

  it("oculta el self-link del feed del día, /all, /stats y RSS; cuenta sólo el externo", async () => {
    const { app, auth } = adminApp();
    await post(app, auth, { title: "Externo", url: "https://a.test/articulo", day: "2026-06-22" });
    await post(app, auth, { title: "🚀 NetFeed en línea", url: SELF_LINK, day: "2026-06-22" });

    const feed = (await (await app.request("/api/links?day=2026-06-22")).json()) as {
      links: { url: string }[];
    };
    expect(feed.links).toHaveLength(1);
    expect(feed.links[0]!.url).toBe("https://a.test/articulo");

    const all = (await (await app.request("/api/links/all")).json()) as { links: { url: string }[] };
    expect(all.links.map((l) => l.url)).toEqual(["https://a.test/articulo"]);

    const stats = (await (await app.request("/api/stats")).json()) as { links: number; days: number };
    expect(stats.links).toBe(1);
    expect(stats.days).toBe(1);

    // El RSS no incluye el self-link como <item> (el dominio propio sí aparece en
    // la cabecera del canal: es el origen del feed, no un ítem).
    const rss = await (await app.request("/feed.xml")).text();
    expect(rss).not.toContain(SELF_LINK);
    expect(rss).not.toContain("<title>🚀 NetFeed en línea</title>");
    expect(rss).toContain("https://a.test/articulo");
  });

  it("un día con SÓLO self-links no aparece en /api/days ni es el día por defecto", async () => {
    const { app, auth } = adminApp();
    await post(app, auth, { title: "Externo", url: "https://a.test/real", day: "2026-06-20" });
    await post(app, auth, { title: "heartbeat", url: SELF_LINK, day: "2026-06-22" });

    const days = (await (await app.request("/api/days")).json()) as { days: string[] };
    expect(days.days).toEqual(["2026-06-20"]);

    // getFeed() sin `day` cae en el día más reciente CON contenido (no el self).
    const feed = (await (await app.request("/api/links")).json()) as { day: string | null };
    expect(feed.day).toBe("2026-06-20");
  });
});

describe("sin PUBLIC_BASE_URL (no-op): el self-link es visible", () => {
  const prev = process.env.PUBLIC_BASE_URL;
  beforeAll(() => {
    delete process.env.PUBLIC_BASE_URL;
  });
  afterAll(() => {
    if (prev !== undefined) process.env.PUBLIC_BASE_URL = prev;
  });

  it("sin dominio propio configurado, no se filtra nada", async () => {
    const { app, auth } = adminApp();
    await post(app, auth, { title: "Externo", url: "https://a.test/articulo", day: "2026-06-22" });
    await post(app, auth, { title: "heartbeat", url: SELF_LINK, day: "2026-06-22" });

    const stats = (await (await app.request("/api/stats")).json()) as { links: number };
    expect(stats.links).toBe(2);
  });
});
