// Wrapper de @hono/zod-validator con un envelope de error consistente para toda
// la API: `{ error: "validation", issues: [{ path, message }] }` con 400.
import { zValidator } from "@hono/zod-validator";
import type { ZodType } from "zod";

export function validateJson<T extends ZodType>(schema: T) {
  return zValidator("json", schema, (result, c) => {
    if (!result.success) {
      const issues = result.error.issues.map((i) => ({
        path: i.path.join("."),
        message: i.message,
      }));
      return c.json({ error: "validation", issues }, 400);
    }
    return undefined;
  });
}
