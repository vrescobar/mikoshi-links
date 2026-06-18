// Épica C — API admin de escritura: auth, validación y creación con tags.
import { describe, expect, it } from "bun:test";
import { adminApp, ADMIN_KEY } from "./helpers";

function post(app: ReturnType<typeof adminApp>["app"], path: string, auth: Record<string, string>, body: unknown) {
  return app.request(path, { method: "POST", headers: auth, body: JSON.stringify(body) });
}

describe("admin auth", () => {
  it("401 con Bearer incorrecto", async () => {
    const { app } = adminApp();
    const res = await app.request("/api/admin/tags", { headers: { authorization: "Bearer nope" } });
    expect(res.status).toBe(401);
  });

  it("200 con Bearer correcto", async () => {
    const { app, auth } = adminApp();
    const res = await app.request("/api/admin/tags", { headers: auth });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ tags: [] });
  });
});

describe("POST /api/admin/tags", () => {
  it("crea un tag y valida el color hex", async () => {
    const { app, auth } = adminApp();
    const ok = await post(app, "/api/admin/tags", auth, { label: "AI", color: "#5eead4" });
    expect(ok.status).toBe(201);
    const { tag } = (await ok.json()) as { tag: { id: string; label: string; color: string } };
    expect(tag.label).toBe("AI");
    expect(tag.color).toBe("#5eead4");
    expect(tag.id).toBeTruthy();

    const bad = await post(app, "/api/admin/tags", auth, { label: "X", color: "red" });
    expect(bad.status).toBe(400);
    expect((await bad.json()) as { error: string }).toMatchObject({ error: "validation" });
  });

  it("rechaza label duplicado (case-insensitive) con 409", async () => {
    const { app, auth } = adminApp();
    await post(app, "/api/admin/tags", auth, { label: "Rust", color: "#ff5a72" });
    const dup = await post(app, "/api/admin/tags", auth, { label: "rust", color: "#ff5a72" });
    expect(dup.status).toBe(409);
  });
});

describe("POST /api/admin/links", () => {
  it("crea noticia derivando domain y day=hoy, upserteando tags", async () => {
    const { app, auth } = adminApp();
    const today = new Date().toISOString().slice(0, 10);
    const res = await post(app, "/api/admin/links", auth, {
      title: "Bun 2.0",
      url: "https://www.example.com/bun-2",
      tags: [{ label: "Runtime" }, { label: "JS", color: "#facc15" }],
    });
    expect(res.status).toBe(201);
    const { link } = (await res.json()) as {
      link: { id: string; domain: string; day: string; tags: { label: string; color: string }[] };
    };
    expect(link.domain).toBe("example.com"); // sin www.
    expect(link.day).toBe(today);
    expect(link.tags.map((t) => t.label).sort()).toEqual(["JS", "Runtime"]);
    expect(link.tags.find((t) => t.label === "JS")?.color).toBe("#facc15");
  });

  it("reutiliza un tag existente por label (no duplica)", async () => {
    const { app, auth } = adminApp();
    await post(app, "/api/admin/tags", auth, { label: "AI", color: "#5eead4" });
    await post(app, "/api/admin/links", auth, {
      title: "n1",
      url: "https://a.test/1",
      tags: [{ label: "ai" }],
    });
    const tagsRes = await app.request("/api/admin/tags", { headers: auth });
    const { tags } = (await tagsRes.json()) as { tags: { label: string; color: string }[] };
    expect(tags).toHaveLength(1);
    expect(tags[0]!.color).toBe("#5eead4"); // mantiene el color original
  });

  it("rechaza url inválida con 400", async () => {
    const { app, auth } = adminApp();
    const res = await post(app, "/api/admin/links", auth, { title: "x", url: "not-a-url" });
    expect(res.status).toBe(400);
  });

  it("rechaza esquemas activos no http(s) con 400 (javascript:/data:/file:)", async () => {
    const { app, auth } = adminApp();
    for (const url of [
      "javascript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "file:///etc/passwd",
      "vbscript:msgbox(1)",
    ]) {
      const res = await post(app, "/api/admin/links", auth, { title: "x", url });
      expect(res.status).toBe(400);
    }
  });

  it("rechaza un cuerpo admin enorme con 413 (cap anti-DoS)", async () => {
    const { app, auth } = adminApp();
    // El cap mira Content-Length (lo envían los clientes reales) y corta antes de
    // Zod. >64 KB declarado → 413, sin llegar a parsear.
    const res = await app.request("/api/admin/links", {
      method: "POST",
      headers: { ...auth, "content-length": String(70 * 1024) },
    });
    expect(res.status).toBe(413);
  });

  it("rechaza fechas imposibles con 400 (mes/día fuera de rango)", async () => {
    const { app, auth } = adminApp();
    for (const day of ["2026-13-01", "2026-02-30", "2026-00-10", "2026-04-31"]) {
      const res = await post(app, "/api/admin/links", auth, { title: "x", url: "https://a.test/d", day });
      expect(res.status).toBe(400);
    }
    // ...pero un 29-feb bisiesto SÍ es válido.
    const leap = await post(app, "/api/admin/links", auth, {
      title: "ok",
      url: "https://a.test/leap",
      day: "2024-02-29",
    });
    expect(leap.status).toBe(201);
  });

  it("acepta un day explícito", async () => {
    const { app, auth } = adminApp();
    const res = await post(app, "/api/admin/links", auth, {
      title: "old",
      url: "https://a.test/old",
      day: "2026-01-01",
    });
    const { link } = (await res.json()) as { link: { day: string } };
    expect(link.day).toBe("2026-01-01");
  });
});

// De-dup por (url canónica, día): el cron nocturno re-escanea 24h y puede
// re-postear; la API debe ser idempotente, no duplicar.
describe("POST /api/admin/links — de-dup idempotente", () => {
  function countLinks(db: ReturnType<typeof adminApp>["db"]): number {
    return db.query<{ n: number }, []>("SELECT COUNT(*) AS n FROM links").get()!.n;
  }

  it("misma URL mismo día → 200 con el enlace existente, sin duplicar", async () => {
    const { app, auth, db } = adminApp();
    const first = await post(app, "/api/admin/links", auth, {
      title: "Original",
      url: "https://a.test/news",
      day: "2026-02-01",
    });
    expect(first.status).toBe(201);
    const { link: a } = (await first.json()) as { link: { id: string } };

    const second = await post(app, "/api/admin/links", auth, {
      title: "Re-posteo (debería ignorarse)",
      url: "https://a.test/news",
      day: "2026-02-01",
    });
    expect(second.status).toBe(200);
    const { link: b } = (await second.json()) as { link: { id: string; title: string } };
    expect(b.id).toBe(a.id); // mismo registro
    expect(b.title).toBe("Original"); // no se piso el título
    expect(countLinks(db)).toBe(1);
  });

  it("colapsa variantes equivalentes (www / utm / slash / fragmento)", async () => {
    const { app, auth, db } = adminApp();
    const urls = [
      "https://www.a.test/x/",
      "https://a.test/x",
      "https://a.test/x?utm_source=tw",
      "https://a.test/x#frag",
    ];
    for (const url of urls) {
      await post(app, "/api/admin/links", auth, { title: "v", url, day: "2026-03-01" });
    }
    expect(countLinks(db)).toBe(1);
  });

  it("misma URL en días distintos → dos registros (scope por día)", async () => {
    const { app, auth, db } = adminApp();
    const a = await post(app, "/api/admin/links", auth, {
      title: "d1",
      url: "https://a.test/shared",
      day: "2026-04-01",
    });
    const b = await post(app, "/api/admin/links", auth, {
      title: "d2",
      url: "https://a.test/shared",
      day: "2026-04-02",
    });
    expect(a.status).toBe(201);
    expect(b.status).toBe(201);
    expect(countLinks(db)).toBe(2);
  });
});

describe("PATCH/DELETE /api/admin/links/:id", () => {
  it("edita parcialmente y reemplaza tags", async () => {
    const { app, auth } = adminApp();
    const created = await post(app, "/api/admin/links", auth, {
      title: "v1",
      url: "https://a.test/x",
      tags: [{ label: "old" }],
    });
    const { link } = (await created.json()) as { link: { id: string } };

    const res = await app.request(`/api/admin/links/${link.id}`, {
      method: "PATCH",
      headers: auth,
      body: JSON.stringify({ title: "v2", tags: [{ label: "new", color: "#67e8f9" }] }),
    });
    expect(res.status).toBe(200);
    const { link: updated } = (await res.json()) as {
      link: { title: string; tags: { label: string }[] };
    };
    expect(updated.title).toBe("v2");
    expect(updated.tags.map((t) => t.label)).toEqual(["new"]);
  });

  it("PATCH vacío → 400", async () => {
    const { app, auth } = adminApp();
    const created = await post(app, "/api/admin/links", auth, { title: "v1", url: "https://a.test/y" });
    const { link } = (await created.json()) as { link: { id: string } };
    const res = await app.request(`/api/admin/links/${link.id}`, {
      method: "PATCH",
      headers: auth,
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(400);
  });

  it("DELETE borra y luego 404", async () => {
    const { app, auth } = adminApp();
    const created = await post(app, "/api/admin/links", auth, { title: "v1", url: "https://a.test/z" });
    const { link } = (await created.json()) as { link: { id: string } };

    const del = await app.request(`/api/admin/links/${link.id}`, { method: "DELETE", headers: auth });
    expect(del.status).toBe(200);
    const del2 = await app.request(`/api/admin/links/${link.id}`, { method: "DELETE", headers: auth });
    expect(del2.status).toBe(404);
  });

  it("PATCH a id inexistente → 404", async () => {
    const { app, auth } = adminApp();
    const res = await app.request(`/api/admin/links/ghost`, {
      method: "PATCH",
      headers: auth,
      body: JSON.stringify({ title: "x" }),
    });
    expect(res.status).toBe(404);
  });
});

// Sanity: la admin key del helper es la que el guard espera.
describe("helper", () => {
  it("usa la admin key configurada", () => {
    expect(ADMIN_KEY).toBe("test-admin-key");
  });
});
