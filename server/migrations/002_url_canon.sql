-- Migración 002 — deduplicación de noticias por (url canónica, día).
--
-- Motivo: el cron nocturno de mikoshi re-escanea las URLs de las últimas 24h y
-- las re-parsea. Sin unicidad, re-postear la misma URL (re-run del cron, o el
-- mismo enlace compartido dos veces) creaba un registro nuevo cada vez, porque
-- `createLink` siempre hacía INSERT con un uuid fresco. Aquí añadimos la
-- garantía DURA (no depende del prompt/LLM):
--
--   * `url_canon` — URL normalizada SÓLO para de-dup (minúsculas en host, sin
--     `www.`, sin fragmento, sin params de tracking, query ordenada, sin slash
--     final). La calcula el backend al escribir (server/src/domain/derive.ts).
--   * índice UNIQUE (url_canon, day) — la misma URL no puede archivarse dos
--     veces el MISMO día. Distintos días sí (decisión de producto: el cron
--     postea con el día del mensaje original).
--
-- Las filas previas a esta migración quedan con `url_canon` NULL; en SQLite los
-- NULL se consideran DISTINTOS en un índice UNIQUE, así que no colisionan entre
-- sí. El backend hace backfill al arrancar (server/db.ts → backfillUrlCanon) con
-- la MISMA canonicalización que usa al escribir, cerrando el de-dup también para
-- el histórico.

ALTER TABLE links ADD COLUMN url_canon TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_links_url_canon_day ON links (url_canon, day);
