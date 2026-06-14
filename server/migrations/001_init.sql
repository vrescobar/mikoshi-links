-- Migración 001 — esquema inicial de Mikoshi Links.
--
-- Modelo: noticias (links) agrupadas por DÍA (una página por día), con tags
-- libres y coloreados (relación N:M). Sin usuarios, sin votos, sin comentarios
-- (decisión de producto: el "cromo" HN de puntos/comentarios se elimina).
--
-- Las migraciones se aplican en orden lexicográfico por server/src/persistence/migrate.ts.
-- Cada fichero debe ser idempotente a nivel de "ya aplicada" (lo garantiza la
-- tabla _migrations); el DDL usa IF NOT EXISTS por seguridad.

CREATE TABLE IF NOT EXISTS links (
  id          TEXT PRIMARY KEY,              -- uuid v4 (texto)
  title       TEXT NOT NULL,
  url         TEXT NOT NULL,
  domain      TEXT NOT NULL,                 -- host derivado de url (p.ej. "lobste.rs")
  day         TEXT NOT NULL,                 -- 'YYYY-MM-DD' — eje de la paginación diaria
  summary     TEXT,                          -- resumen/nota opcional (lo puede poner mikoshi)
  sort_rank   INTEGER NOT NULL DEFAULT 0,    -- orden dentro del día (asc); empate → created_at
  created_at  TEXT NOT NULL,                 -- ISO-8601 UTC
  updated_at  TEXT NOT NULL
);

-- Listado por día (la query caliente de la portada).
CREATE INDEX IF NOT EXISTS idx_links_day ON links (day DESC, sort_rank ASC, created_at ASC);

-- Tags libres con color propio. `label` único (case-insensitive vía COLLATE
-- NOCASE) para que mikoshi pueda reutilizar una categoría existente en vez de
-- duplicarla con otra capitalización.
CREATE TABLE IF NOT EXISTS tags (
  id          TEXT PRIMARY KEY,              -- uuid v4 (texto)
  label       TEXT NOT NULL COLLATE NOCASE,
  color       TEXT NOT NULL,                 -- hex '#rrggbb' (validado en la capa HTTP)
  glyph       TEXT,                          -- glifo opcional (p.ej. '✦'), estilo NetFeed
  created_at  TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_tags_label ON tags (label);

-- Relación N:M noticia↔tag.
CREATE TABLE IF NOT EXISTS link_tags (
  link_id  TEXT NOT NULL REFERENCES links (id) ON DELETE CASCADE,
  tag_id   TEXT NOT NULL REFERENCES tags (id) ON DELETE CASCADE,
  PRIMARY KEY (link_id, tag_id)
);
CREATE INDEX IF NOT EXISTS idx_link_tags_tag ON link_tags (tag_id);
