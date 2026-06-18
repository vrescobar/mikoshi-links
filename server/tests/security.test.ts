// Unit (in-memory) del hardening: cabeceras de seguridad, comparación timing-safe
// de la admin key y rate-limit de /api/admin/*. Complementa la suite e2e
// (e2e-security.test.ts), que audita el deploy real.
import { describe, it, expect } from "bun:test";
import { adminApp, ADMIN_KEY } from "./helpers";
import { safeEqual } from "../src/http/security";

describe("cabeceras de seguridad", () => {
  it("añade las cabeceras de hardening en respuestas públicas", async () => {
    const { app } = adminApp();
    const res = await app.request("/api/health");
    expect(res.status).toBe(200);
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("x-frame-options")).toBe("DENY");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    expect(res.headers.get("strict-transport-security")).toContain("max-age=");
    const csp = res.headers.get("content-security-policy") ?? "";
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    // El framework no debe anunciarse.
    expect(res.headers.get("x-powered-by")).toBeNull();
  });

  it("también cubre el RSS", async () => {
    const { app } = adminApp();
    const res = await app.request("/feed.xml");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("content-security-policy")).toBeTruthy();
  });
});

describe("safeEqual (timing-safe)", () => {
  it("es true sólo para cadenas idénticas", () => {
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("abc", "abcd")).toBe(false); // longitudes distintas
    expect(safeEqual("", "")).toBe(true);
  });
});

describe("guard admin", () => {
  it("rechaza un Bearer incorrecto con 401 y sin datos", async () => {
    const { app } = adminApp();
    const res = await app.request("/api/admin/tags", {
      headers: { authorization: "Bearer no-soy-la-key" },
    });
    expect(res.status).toBe(401);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toEqual({ error: "unauthorized" });
    expect(body.tags).toBeUndefined();
  });

  it("acepta el Bearer correcto", async () => {
    const { app } = adminApp();
    const res = await app.request("/api/admin/tags", {
      headers: { authorization: `Bearer ${ADMIN_KEY}` },
    });
    expect(res.status).toBe(200);
  });
});

describe("rate-limit /api/admin/*", () => {
  it("devuelve 429 al exceder el límite por ventana", async () => {
    const { app } = adminApp();
    const auth = { authorization: "Bearer wrong" }; // cuenta aunque sea 401
    // El límite es 20/min; las primeras 20 pasan el rate-limit (y dan 401),
    // la 21ª debe ser frenada con 429 antes de llegar al guard.
    let seen429 = false;
    const firstStatuses: number[] = [];
    for (let i = 0; i < 25; i++) {
      const res = await app.request("/api/admin/tags", { headers: auth });
      if (i < 20) firstStatuses.push(res.status);
      if (res.status === 429) {
        seen429 = true;
        expect(res.headers.get("retry-after")).toBeTruthy();
        break;
      }
    }
    expect(firstStatuses.every((s) => s === 401)).toBe(true);
    expect(seen429).toBe(true);
  });

  it("NO se puede saltar el límite rotando X-Forwarded-For (F4)", async () => {
    // Sin TRUST_PROXY (def. en tests) el XFF se IGNORA: rotar la cabecera no crea
    // cubetas nuevas, así que el 429 sigue apareciendo. (Con el bug anterior, cada
    // XFF distinto era una cubeta fresca y el límite nunca se alcanzaba.)
    const { app } = adminApp();
    let seen429 = false;
    for (let i = 0; i < 25; i++) {
      const res = await app.request("/api/admin/tags", {
        headers: { authorization: "Bearer wrong", "x-forwarded-for": `9.9.9.${i}` },
      });
      if (res.status === 429) {
        seen429 = true;
        break;
      }
    }
    expect(seen429).toBe(true);
  });
});
