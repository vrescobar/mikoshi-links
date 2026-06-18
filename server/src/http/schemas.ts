// Esquemas Zod del contrato de escritura (admin) y validaciones compartidas.
// Validamos en el borde HTTP; los repos confían en datos ya saneados.
import { z } from "zod";

/** Hex '#rrggbb' (lo que guarda la columna `color`). */
const hexColor = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, "color debe ser hex '#rrggbb'");

/** Día 'YYYY-MM-DD'. El regex sólo valida la FORMA; el refine rechaza fechas
 *  imposibles ('2026-13-40', '2026-02-30') comprobando que el round-trip por Date
 *  conserva año/mes/día — si no, el mes/día desbordó. */
const ymd = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "day debe ser 'YYYY-MM-DD'")
  .refine((s) => {
    const [y, m, d] = s.split("-").map(Number) as [number, number, number];
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  }, "day no es una fecha válida del calendario");

/** URL http(s). `z.url()` acepta cualquier esquema parseable (javascript:, data:,
 *  file:…); la SPA renderiza `url` como href y la pasa a window.open, así que
 *  restringimos a http(s) en el borde — defensa contra esquemas activos aunque la
 *  escritura sólo la haga mikoshi. */
const httpUrl = z
  .string()
  .url()
  .max(2000)
  .refine((u) => /^https?:\/\//i.test(u), "url debe empezar por http:// o https://");

/** Glifo corto opcional (estilo NetFeed). */
const glyph = z.string().min(1).max(8);

/** Tag embebido al crear/editar una noticia: `label` obligatorio, color opcional. */
const tagInput = z.object({
  label: z.string().trim().min(1).max(40),
  color: hexColor.optional(),
  glyph: glyph.nullish(),
});

/** POST /api/admin/tags */
export const createTagSchema = z.object({
  label: z.string().trim().min(1).max(40),
  color: hexColor,
  glyph: glyph.nullish(),
});

/** POST /api/admin/links */
export const createLinkSchema = z.object({
  title: z.string().trim().min(1).max(300),
  url: httpUrl,
  day: ymd.optional(),
  summary: z.string().max(2000).nullish(),
  sortRank: z.number().int().optional(),
  tags: z.array(tagInput).max(20).optional(),
});

/** PATCH /api/admin/links/:id — edición parcial (al menos un campo). */
export const updateLinkSchema = z
  .object({
    title: z.string().trim().min(1).max(300),
    url: httpUrl,
    day: ymd,
    summary: z.string().max(2000).nullable(),
    sortRank: z.number().int(),
    tags: z.array(tagInput).max(20),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: "el patch no puede estar vacío" });

export type CreateTagBody = z.infer<typeof createTagSchema>;
export type CreateLinkBody = z.infer<typeof createLinkSchema>;
export type UpdateLinkBody = z.infer<typeof updateLinkSchema>;
