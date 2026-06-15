// Tests in-process del skill `links`. Mockeamos `fetch` para no necesitar un
// servidor: comprobamos que cada tool llama al endpoint correcto con el Bearer y
// normaliza la respuesta para el LLM.
import { afterEach, describe, expect, it } from "bun:test";
import { runLinks, type LinksEnv } from "./lib";

const ENV: LinksEnv = {
  MIKOSHI_LINKS_ADMIN_KEY: "k3y",
  MIKOSHI_LINKS_API_URL: "http://127.0.0.1:7100",
};

interface Captured {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

/** Sustituye fetch por uno que captura la request y responde `json` con `status`. */
function mockFetch(json: unknown, status = 200): { calls: Captured[] } {
  const calls: Captured[] = [];
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const headers = (init?.headers ?? {}) as Record<string, string>;
    calls.push({
      url: String(url),
      method: init?.method ?? "GET",
      headers,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    return new Response(JSON.stringify(json), {
      status,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
  return { calls };
}

describe("runLinks — guards", () => {
  it("falla sin admin key", async () => {
    const res = await runLinks({ tool: "list_tags", input: {} }, {});
    expect(res.status).toBe("failed");
  });

  it("tool desconocido → failed", async () => {
    const res = await runLinks({ tool: "nope", input: {} }, ENV);
    expect(res.status).toBe("failed");
  });
});

describe("list_tags", () => {
  it("GET /api/admin/tags con Bearer y normaliza", async () => {
    const { calls } = mockFetch({
      tags: [{ id: "x", label: "AI", color: "#5eead4", glyph: null, createdAt: "t" }],
    });
    const res = await runLinks({ tool: "list_tags", input: {} }, ENV);
    expect(res).toEqual({ status: "succeeded", output: { tags: [{ label: "AI", color: "#5eead4", glyph: null }] } });
    expect(calls[0]!.url).toBe("http://127.0.0.1:7100/api/admin/tags");
    expect(calls[0]!.headers.authorization).toBe("Bearer k3y");
  });

  it("propaga el error de la API", async () => {
    mockFetch({ error: "unauthorized" }, 401);
    const res = await runLinks({ tool: "list_tags", input: {} }, ENV);
    expect(res.status).toBe("failed");
    if (res.status === "failed") expect(res.error).toContain("401");
  });
});

describe("list_recent_links", () => {
  it("GET /api/links?day= y normaliza tags a labels", async () => {
    const { calls } = mockFetch({
      day: "2026-06-10",
      links: [
        {
          title: "t",
          url: "https://a.test/1",
          domain: "a.test",
          day: "2026-06-10",
          summary: null,
          tags: [{ label: "AI", color: "#5eead4", glyph: null }],
        },
      ],
    });
    const res = await runLinks({ tool: "list_recent_links", input: { day: "2026-06-10" } }, ENV);
    expect(res.status).toBe("succeeded");
    if (res.status === "succeeded") {
      expect(res.output).toEqual({
        day: "2026-06-10",
        links: [
          {
            title: "t",
            url: "https://a.test/1",
            domain: "a.test",
            day: "2026-06-10",
            summary: null,
            tags: ["AI"],
          },
        ],
      });
    }
    expect(calls[0]!.url).toContain("?day=2026-06-10");
  });
});

describe("post_link", () => {
  it("POST /api/admin/links con payload saneado", async () => {
    const { calls } = mockFetch(
      {
        link: {
          title: "Bun 2.0",
          url: "https://bun.sh",
          domain: "bun.sh",
          day: "2026-06-14",
          summary: null,
          tags: [{ label: "JS", color: "#facc15", glyph: null }],
        },
      },
      201,
    );
    const res = await runLinks(
      {
        tool: "post_link",
        input: { title: "  Bun 2.0 ", url: "https://bun.sh", tags: [{ label: " JS ", color: "#facc15" }] },
      },
      ENV,
    );
    expect(res.status).toBe("succeeded");
    expect(calls[0]!.method).toBe("POST");
    expect(calls[0]!.body).toEqual({ title: "Bun 2.0", url: "https://bun.sh", tags: [{ label: "JS", color: "#facc15" }] });
  });

  it("falla si falta title/url (antes de llamar a la API)", async () => {
    const { calls } = mockFetch({}, 201);
    const res = await runLinks({ tool: "post_link", input: { url: "https://x.test" } }, ENV);
    expect(res.status).toBe("failed");
    expect(calls).toHaveLength(0); // no se llegó a llamar a la API
  });
});

// Contrato de EXPOSICIÓN: el body que sale hacia mikoshi-links no debe contener
// más que {title,url,day,summary,tags}. Aunque el LLM (o un parse) inyecte campos
// extra —thumbnails base64, og_json, ids de WhatsApp, secretos— se descartan en
// el origen. El único credential que cruza es el Bearer, y SÓLO en la cabecera.
const ALLOWED_BODY_KEYS = new Set(["title", "url", "day", "summary", "tags"]);

describe("post_link — contrato de exposición", () => {
  it("descarta cualquier campo fuera de {title,url,day,summary,tags}", async () => {
    const { calls } = mockFetch({ link: { title: "t", url: "https://x.test", domain: "x.test", day: "2026-06-14", summary: null, tags: [] } }, 201);
    await runLinks(
      {
        tool: "post_link",
        input: {
          title: "Una noticia",
          url: "https://x.test/articulo",
          day: "2026-06-14",
          summary: "resumen",
          tags: [{ label: "AI" }],
          // Basura que NUNCA debe viajar:
          jpegThumbnail: "/9j/4AAQSkZJRgABAQ...",
          ogJson: { image: "https://x.test/og.png" },
          chatJid: "120363224736198801@g.us",
          messageId: "ABCD1234",
          secret: "no-debe-salir",
          authorization: "Bearer robado",
          id: "internal-uuid",
        },
      },
      ENV,
    );
    const body = calls[0]!.body as Record<string, unknown>;
    for (const k of Object.keys(body)) {
      expect(ALLOWED_BODY_KEYS.has(k)).toBe(true);
    }
    expect("jpegThumbnail" in body).toBe(false);
    expect("ogJson" in body).toBe(false);
    expect("chatJid" in body).toBe(false);
    expect("secret" in body).toBe(false);
    expect("authorization" in body).toBe(false);
  });

  it("el token va sólo en la cabecera, nunca en el body", async () => {
    const { calls } = mockFetch({ link: { title: "t", url: "https://x.test", domain: "x.test", day: "2026-06-14", summary: null, tags: [] } }, 201);
    await runLinks({ tool: "post_link", input: { title: "t", url: "https://x.test" } }, ENV);
    const call = calls[0]!;
    expect(call.headers.authorization).toBe("Bearer k3y");
    // La key no debe aparecer serializada en el cuerpo.
    expect(JSON.stringify(call.body)).not.toContain("k3y");
  });

  it("sin admin key no realiza NINGÚN fetch (no fuga de red)", async () => {
    const { calls } = mockFetch({}, 200);
    const res = await runLinks(
      { tool: "post_link", input: { title: "t", url: "https://x.test" } },
      { MIKOSHI_LINKS_API_URL: "http://127.0.0.1:7100" },
    );
    expect(res.status).toBe("failed");
    expect(calls).toHaveLength(0);
  });
});
