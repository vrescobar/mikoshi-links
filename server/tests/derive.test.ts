// Canonicalización de URL para de-dup (migración 002): determinista,
// idempotente, y agresiva con tracking/slash/fragmento pero conservadora con la
// identidad real del recurso (host+path+query significativa).
import { describe, expect, it } from "bun:test";
import { canonicalUrl, domainFromUrl } from "../src/domain/derive";

describe("canonicalUrl", () => {
  it("quita www., fragmento y slash final", () => {
    expect(canonicalUrl("https://www.example.com/post/")).toBe("https://example.com/post");
    expect(canonicalUrl("https://example.com/post#section")).toBe("https://example.com/post");
  });

  it("descarta params de tracking pero conserva los significativos", () => {
    expect(canonicalUrl("https://a.test/x?utm_source=tw&utm_medium=social")).toBe("https://a.test/x");
    expect(canonicalUrl("https://a.test/x?id=42&fbclid=abc")).toBe("https://a.test/x?id=42");
  });

  it("ordena el query para estabilidad", () => {
    expect(canonicalUrl("https://a.test/x?b=2&a=1")).toBe(canonicalUrl("https://a.test/x?a=1&b=2"));
  });

  it("es idempotente: canon(canon(x)) === canon(x)", () => {
    const once = canonicalUrl("https://WWW.Example.com/Post/?utm_source=tw#frag");
    expect(canonicalUrl(once)).toBe(once);
  });

  it("colapsa variantes equivalentes de la misma noticia", () => {
    const a = canonicalUrl("https://www.example.com/a/");
    const b = canonicalUrl("https://example.com/a?utm_campaign=x");
    const c = canonicalUrl("https://example.com/a#top");
    expect(a).toBe(b);
    expect(b).toBe(c);
  });

  it("distingue recursos realmente distintos", () => {
    expect(canonicalUrl("https://a.test/x")).not.toBe(canonicalUrl("https://a.test/y"));
    expect(canonicalUrl("https://a.test/x?id=1")).not.toBe(canonicalUrl("https://a.test/x?id=2"));
  });

  it("normaliza textualmente lo que no parsea como URL", () => {
    expect(canonicalUrl("  NOT-a-url/ ")).toBe("not-a-url");
  });

  it("domainFromUrl sigue intacto", () => {
    expect(domainFromUrl("https://www.lobste.rs/x")).toBe("lobste.rs");
  });
});
