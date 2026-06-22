// El access-log admin emite una línea JSON por petición a /api/admin/* con su
// status final (incl. 401), y NUNCA filtra el Bearer ni el cuerpo.
import { afterEach, describe, expect, it } from "bun:test";
import { adminApp, ADMIN_KEY } from "./helpers";

const realLog = console.log;
afterEach(() => {
  console.log = realLog;
});

/** Captura las líneas que pasa por console.log durante el callback. */
async function captureLog(fn: () => Promise<void>): Promise<string[]> {
  const lines: string[] = [];
  console.log = (...args: unknown[]) => {
    lines.push(args.map(String).join(" "));
  };
  try {
    await fn();
  } finally {
    console.log = realLog;
  }
  return lines;
}

describe("access-log admin", () => {
  it("registra una petición admin (método, ruta, status) en JSON", async () => {
    const { app, auth } = adminApp();
    const lines = await captureLog(async () => {
      const res = await app.request("/api/admin/tags", { headers: auth });
      expect(res.status).toBe(200);
    });

    const entry = lines.map((l) => JSON.parse(l)).find((e) => e.evt === "admin");
    expect(entry).toBeDefined();
    expect(entry).toMatchObject({ evt: "admin", method: "GET", path: "/api/admin/tags", status: 200 });
    expect(typeof entry.ms).toBe("number");
    expect(typeof entry.ip).toBe("string");
  });

  it("registra también los rechazos (401) del guard Bearer", async () => {
    const { app } = adminApp();
    const lines = await captureLog(async () => {
      const res = await app.request("/api/admin/tags", { headers: { authorization: "Bearer nope" } });
      expect(res.status).toBe(401);
    });
    const entry = lines.map((l) => JSON.parse(l)).find((e) => e.evt === "admin");
    expect(entry).toMatchObject({ status: 401, path: "/api/admin/tags" });
  });

  it("NUNCA registra el token Bearer ni el cuerpo", async () => {
    const { app, auth } = adminApp();
    const lines = await captureLog(async () => {
      await app.request("/api/admin/links", {
        method: "POST",
        headers: auth,
        body: JSON.stringify({ title: "secreto-en-cuerpo", url: "https://a.test/x" }),
      });
    });
    const joined = lines.join("\n");
    expect(joined).not.toContain(ADMIN_KEY);
    expect(joined).not.toContain("secreto-en-cuerpo");
  });

  it("no registra peticiones públicas (sólo /api/admin/*)", async () => {
    const { app } = adminApp();
    const lines = await captureLog(async () => {
      await app.request("/api/stats");
    });
    expect(lines.map((l) => JSON.parse(l)).some((e) => e.evt === "admin")).toBe(false);
  });
});
