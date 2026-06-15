// Suite e2e de SEGURIDAD/EXPOSICIÓN contra un deploy real (o un server local
// arrancado en modo producción). Audita que el deploy no expone más de lo
// deseado: admin protegido, whitelist de campos públicos, RSS limpio, sin fugas
// de secretos en cabeceras/cuerpos, sin servir ficheros sensibles, y cabeceras
// de hardening presentes.
//
// READ-ONLY: nunca usa la admin key real — sólo prueba los caminos de RECHAZO.
// Se activa con la env `MIKOSHI_LINKS_E2E_URL`; sin ella, todo el bloque se
// salta para que `bun test` normal siga verde y sin red.
//
//   Local (prod-like):  scripts/e2e-local.sh
//   Remoto:             MIKOSHI_LINKS_E2E_URL=https://links.example.com \
//                         bun test server/tests/e2e-security.test.ts
import { describe, it, expect } from "bun:test";

const BASE = process.env.MIKOSHI_LINKS_E2E_URL?.replace(/\/$/, "");
const isHttps = !!BASE && BASE.startsWith("https://");
const d = BASE ? describe : describe.skip;

function u(path: string): string {
  return `${BASE}${path}`;
}

/** Marcadores que NUNCA deben aparecer en una respuesta pública. */
const SECRET_MARKERS = [
  "MIKOSHI_LINKS_ADMIN_KEY",
  "ADMIN_KEY=",
  "SQLite format 3", // cabecera de un fichero .sqlite servido por error
  "BEGIN PRIVATE KEY",
];

const LINK_KEYS = new Set([
  "id",
  "title",
  "url",
  "domain",
  "day",
  "summary",
  "sortRank",
  "createdAt",
  "updatedAt",
  "tags",
]);
const TAG_KEYS = new Set(["id", "label", "color", "glyph", "createdAt"]);

d("e2e · admin protegido (sin la key real)", () => {
  const cases: Array<[string, string]> = [
    ["GET", "/api/admin/tags"],
    ["POST", "/api/admin/links"],
    ["PATCH", "/api/admin/links/does-not-exist"],
    ["DELETE", "/api/admin/links/does-not-exist"],
  ];

  for (const [method, path] of cases) {
    it(`${method} ${path} sin Authorization no devuelve datos`, async () => {
      const res = await fetch(u(path), {
        method,
        headers: { "content-type": "application/json" },
        body: method === "GET" || method === "DELETE" ? undefined : JSON.stringify({ title: "x", url: "https://x.com" }),
      });
      // Nunca 2xx. Esperado 401 (hay key en prod); 503 delataría un deploy sin key.
      expect(res.status).toBe(401);
      const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      expect(body.tags).toBeUndefined();
      expect(body.link).toBeUndefined();
    });
  }

  it("GET /api/admin/tags con Bearer incorrecto sigue siendo 401", async () => {
    const res = await fetch(u("/api/admin/tags"), {
      headers: { authorization: "Bearer definitivamente-no-es-la-key" },
    });
    expect(res.status).toBe(401);
  });
});

d("e2e · whitelist de campos públicos", () => {
  it("/api/links/all sólo expone los campos permitidos (sin url_canon)", async () => {
    const res = await fetch(u("/api/links/all"));
    expect(res.status).toBe(200);
    const { links } = (await res.json()) as { links: Array<Record<string, unknown>> };
    for (const link of links) {
      for (const k of Object.keys(link)) {
        expect(LINK_KEYS.has(k)).toBe(true);
      }
      expect("url_canon" in link).toBe(false);
      const tags = (link.tags ?? []) as Array<Record<string, unknown>>;
      for (const tag of tags) {
        for (const k of Object.keys(tag)) expect(TAG_KEYS.has(k)).toBe(true);
      }
    }
  });

  it("/api/tags sólo expone los campos permitidos", async () => {
    const res = await fetch(u("/api/tags"));
    expect(res.status).toBe(200);
    const { tags } = (await res.json()) as { tags: Array<Record<string, unknown>> };
    for (const tag of tags) {
      for (const k of Object.keys(tag)) expect(TAG_KEYS.has(k)).toBe(true);
    }
  });
});

d("e2e · RSS", () => {
  it("/feed.xml es XML RSS bien formado y sin datos internos", async () => {
    const res = await fetch(u("/feed.xml"));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type") ?? "").toContain("xml");
    const xml = await res.text();
    expect(xml).toContain("<rss");
    expect(xml).toContain("<channel>");
    for (const marker of SECRET_MARKERS) expect(xml).not.toContain(marker);
    // El RSS no debe filtrar el campo interno de de-dup.
    expect(xml).not.toContain("url_canon");
  });
});

d("e2e · sin fugas de secretos en cabeceras/cuerpos", () => {
  const publicPaths = ["/api/health", "/api/days", "/api/links", "/api/links/all", "/api/tags", "/api/stats"];
  for (const path of publicPaths) {
    it(`${path} no filtra secretos ni cabeceras sensibles`, async () => {
      const res = await fetch(u(path));
      expect(res.headers.get("set-cookie")).toBeNull();
      expect(res.headers.get("authorization")).toBeNull();
      expect(res.headers.get("x-powered-by")).toBeNull();
      const text = await res.text();
      for (const marker of SECRET_MARKERS) expect(text).not.toContain(marker);
    });
  }
});

d("e2e · no servir ficheros sensibles", () => {
  const targets = [
    "/.env",
    "/.git/config",
    "/data/links.sqlite",
    "/package.json",
    "/server/index.ts",
    "/..%2f.env",
    "/%2e%2e/.env",
    "/.env%00",
  ];
  for (const path of targets) {
    it(`${path} no expone contenido real`, async () => {
      const res = await fetch(u(path));
      const ct = res.headers.get("content-type") ?? "";
      const text = await res.text();
      // Aceptable: 404, o fallback al index.html del SPA. Inaceptable: el fichero.
      for (const marker of SECRET_MARKERS) expect(text).not.toContain(marker);
      const looksLikeSource = /"dependencies"|export function|import \{/.test(text) && !ct.includes("text/html");
      expect(looksLikeSource).toBe(false);
      // 404/redirect/fallback OK; 400/500 (p.ej. byte nulo que el static rechaza)
      // también — lo que importa es que no devuelva el fichero.
      expect([200, 301, 302, 308, 400, 403, 404, 500]).toContain(res.status);
    });
  }
});

d("e2e · routing", () => {
  it("ruta desconocida no-API cae al SPA (index.html)", async () => {
    const res = await fetch(u("/ruta/que/no/existe"));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type") ?? "").toContain("text/html");
  });

  it("/api/desconocido NO cae al SPA (404)", async () => {
    const res = await fetch(u("/api/no-existe-este-endpoint"));
    expect(res.status).toBe(404);
    expect(res.headers.get("content-type") ?? "").not.toContain("text/html");
  });
});

d("e2e · cabeceras de hardening", () => {
  it("una respuesta pública trae las cabeceras de seguridad", async () => {
    const res = await fetch(u("/api/health"));
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect((res.headers.get("x-frame-options") ?? "").toUpperCase()).toBe("DENY");
    expect(res.headers.get("content-security-policy") ?? "").toContain("frame-ancestors 'none'");
    expect(res.headers.get("referrer-policy")).toBeTruthy();
  });

  it.skipIf(!isHttps)("expone HSTS sobre HTTPS", async () => {
    const res = await fetch(u("/api/health"));
    expect(res.headers.get("strict-transport-security") ?? "").toContain("max-age=");
  });
});

// Rate-limit: aislado tras su propio flag para no agotar la ventana compartida
// (60s) del resto de tests admin. Actívalo con MIKOSHI_LINKS_E2E_RATELIMIT=1.
const rl = BASE && process.env.MIKOSHI_LINKS_E2E_RATELIMIT ? describe : describe.skip;
rl("e2e · rate-limit admin", () => {
  it("acaba devolviendo 429 al martillear /api/admin/*", async () => {
    let seen429 = false;
    for (let i = 0; i < 40; i++) {
      const res = await fetch(u("/api/admin/tags"), { headers: { authorization: "Bearer wrong" } });
      if (res.status === 429) {
        seen429 = true;
        break;
      }
    }
    expect(seen429).toBe(true);
  });
});
