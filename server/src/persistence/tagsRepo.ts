// Repositorio de tags. Queries parametrizadas sobre la tabla `tags`. El label es
// UNIQUE COLLATE NOCASE, así que la reutilización por label es case-insensitive
// sin esfuerzo extra (mikoshi reutiliza categorías previas en vez de duplicar).
import type { Db } from "../../db";
import type { Tag } from "../domain/entities";
import { colorForLabel } from "../domain/derive";

interface TagRow {
  id: string;
  label: string;
  color: string;
  glyph: string | null;
  created_at: string;
}

function mapTag(r: TagRow): Tag {
  return { id: r.id, label: r.label, color: r.color, glyph: r.glyph, createdAt: r.created_at };
}

/** Entrada de tag al crear/asociar: sólo `label` es obligatorio. */
export interface TagInput {
  label: string;
  /** Hex '#rrggbb'. Si falta y el tag es nuevo, se deriva del label. */
  color?: string;
  glyph?: string | null;
}

/** Todos los tags (paleta completa), ordenados por label. */
export function listTags(db: Db): Tag[] {
  return db
    .query<TagRow, []>("SELECT id, label, color, glyph, created_at FROM tags ORDER BY label COLLATE NOCASE ASC")
    .all()
    .map(mapTag);
}

/** Busca un tag por label (case-insensitive vía COLLATE NOCASE del esquema). */
export function getTagByLabel(db: Db, label: string): Tag | null {
  const r = db
    .query<TagRow, [string]>("SELECT id, label, color, glyph, created_at FROM tags WHERE label = ?")
    .get(label);
  return r ? mapTag(r) : null;
}

/** Crea un tag nuevo. Falla si el label ya existe (UNIQUE) — usa upsert si dudas. */
export function createTag(db: Db, input: TagInput): Tag {
  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  const color = input.color ?? colorForLabel(input.label);
  const glyph = input.glyph ?? null;
  db.query("INSERT INTO tags (id, label, color, glyph, created_at) VALUES (?, ?, ?, ?, ?)").run(
    id,
    input.label,
    color,
    glyph,
    createdAt,
  );
  return { id, label: input.label, color, glyph, createdAt };
}

/**
 * Reutiliza el tag con ese label si existe; si no, lo crea (con el color dado o
 * uno derivado). Es la operación que usa el camino de escritura de links para no
 * duplicar categorías.
 */
export function upsertTagByLabel(db: Db, input: TagInput): Tag {
  const existing = getTagByLabel(db, input.label);
  if (existing) return existing;
  return createTag(db, input);
}
