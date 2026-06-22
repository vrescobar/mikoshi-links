// Repositorio de links (noticias). Resuelve los tags de cada link SIN N+1: una
// sola query con `IN (...)` sobre el conjunto de ids del día y agrupación en JS.
import type { Db } from "../../db";
import type { Link, LinkWithTags, Tag } from "../domain/entities";
import { domainFromUrl, canonicalUrl } from "../domain/derive";
import { selfDomain } from "../config";
import { upsertTagByLabel, type TagInput } from "./tagsRepo";

/**
 * Cláusula SQL para excluir de las LECTURAS los enlaces al dominio propio
 * (`PUBLIC_BASE_URL`): el feed no se lista a sí mismo. El heartbeat que mikoshi
 * autopublica cada día apunta al dominio propio y es no-contenido; aquí se oculta
 * sin borrarlo. Sin `PUBLIC_BASE_URL` ⇒ cláusula vacía (no-op).
 */
function selfFilter(): { clause: string; params: string[] } {
  const self = selfDomain();
  return self ? { clause: "domain <> ?", params: [self] } : { clause: "", params: [] };
}

interface LinkRow {
  id: string;
  title: string;
  url: string;
  domain: string;
  day: string;
  summary: string | null;
  sort_rank: number;
  created_at: string;
  updated_at: string;
}

function mapLink(r: LinkRow): Link {
  return {
    id: r.id,
    title: r.title,
    url: r.url,
    domain: r.domain,
    day: r.day,
    summary: r.summary,
    sortRank: r.sort_rank,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

/** Resuelve los tags de un conjunto de links en UNA query (sin N+1). */
function attachTags(db: Db, rows: LinkRow[]): LinkWithTags[] {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const placeholders = ids.map(() => "?").join(", ");
  const tagRows = db
    .query<
      {
        link_id: string;
        id: string;
        label: string;
        color: string;
        glyph: string | null;
        created_at: string;
      },
      string[]
    >(
      `SELECT lt.link_id, t.id, t.label, t.color, t.glyph, t.created_at
         FROM link_tags lt
         JOIN tags t ON t.id = lt.tag_id
        WHERE lt.link_id IN (${placeholders})
        ORDER BY t.label COLLATE NOCASE ASC`,
    )
    .all(...ids);

  const byLink = new Map<string, Tag[]>();
  for (const tr of tagRows) {
    const tag: Tag = {
      id: tr.id,
      label: tr.label,
      color: tr.color,
      glyph: tr.glyph,
      createdAt: tr.created_at,
    };
    const list = byLink.get(tr.link_id);
    if (list) list.push(tag);
    else byLink.set(tr.link_id, [tag]);
  }
  return rows.map((r) => ({ ...mapLink(r), tags: byLink.get(r.id) ?? [] }));
}

/** Conteos globales para la portada (boot sequence): total de links y de días. */
export function countStats(db: Db): { links: number; days: number } {
  const { clause, params } = selfFilter();
  const where = clause ? `WHERE ${clause}` : "";
  const links =
    db.query<{ n: number }, string[]>(`SELECT COUNT(*) AS n FROM links ${where}`).get(...params)?.n ?? 0;
  const days =
    db
      .query<{ n: number }, string[]>(`SELECT COUNT(DISTINCT day) AS n FROM links ${where}`)
      .get(...params)?.n ?? 0;
  return { links, days };
}

/** Todas las noticias (todos los días) con sus tags, SIEMPRE en orden
 *  cronológico inverso (lo más nuevo primero). Es el orden canónico del feed,
 *  del feed RSS y del corpus de búsqueda. Se ignora `sort_rank` a propósito:
 *  manda la cronología. */
export function listAllLinks(db: Db): LinkWithTags[] {
  const { clause, params } = selfFilter();
  const where = clause ? `WHERE ${clause}` : "";
  const rows = db
    .query<LinkRow, string[]>(`SELECT * FROM links ${where} ORDER BY day DESC, created_at DESC`)
    .all(...params);
  return attachTags(db, rows);
}

/** Días distintos con noticias, descendente (eje de la paginación). */
export function listDays(db: Db): string[] {
  const { clause, params } = selfFilter();
  const where = clause ? `WHERE ${clause}` : "";
  return db
    .query<{ day: string }, string[]>(`SELECT DISTINCT day FROM links ${where} ORDER BY day DESC`)
    .all(...params)
    .map((r) => r.day);
}

function latestDay(db: Db): string | null {
  const { clause, params } = selfFilter();
  const where = clause ? `WHERE ${clause}` : "";
  const r = db
    .query<{ day: string }, string[]>(`SELECT day FROM links ${where} ORDER BY day DESC LIMIT 1`)
    .get(...params);
  return r?.day ?? null;
}

/** Noticias de un día con sus tags resueltos, en orden de portada. */
export function listLinksByDay(db: Db, day: string): LinkWithTags[] {
  const { clause, params } = selfFilter();
  const extra = clause ? ` AND ${clause}` : "";
  const rows = db
    .query<LinkRow, string[]>(
      `SELECT * FROM links WHERE day = ?${extra} ORDER BY sort_rank ASC, created_at ASC`,
    )
    .all(day, ...params);
  return attachTags(db, rows);
}

/** Feed de un día (el más reciente si se omite). `day: null` ⇒ sin contenido. */
export function getFeed(db: Db, day?: string | null): { day: string | null; links: LinkWithTags[] } {
  const target = day ?? latestDay(db);
  if (!target) return { day: null, links: [] };
  return { day: target, links: listLinksByDay(db, target) };
}

/** Un link por id con sus tags, o null si no existe. */
export function getLink(db: Db, id: string): LinkWithTags | null {
  const r = db.query<LinkRow, [string]>("SELECT * FROM links WHERE id = ?").get(id);
  return r ? (attachTags(db, [r])[0] ?? null) : null;
}

/** Asocia (idempotente) una lista de tags a un link, upserteando por label. */
function setLinkTags(db: Db, linkId: string, tags: TagInput[]): void {
  for (const t of tags) {
    const tag = upsertTagByLabel(db, t);
    db.query("INSERT OR IGNORE INTO link_tags (link_id, tag_id) VALUES (?, ?)").run(linkId, tag.id);
  }
}

export interface CreateLinkInput {
  title: string;
  url: string;
  /** 'YYYY-MM-DD'. Por defecto, hoy (UTC). */
  day?: string;
  summary?: string | null;
  sortRank?: number;
  tags?: TagInput[];
}

/** Hoy en UTC como 'YYYY-MM-DD'. */
function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Busca una noticia por (url canónica, día), o null. Eje del de-dup. */
function findByCanonDay(db: Db, urlCanon: string, day: string): LinkWithTags | null {
  const r = db
    .query<LinkRow, [string, string]>("SELECT * FROM links WHERE url_canon = ? AND day = ?")
    .get(urlCanon, day);
  return r ? (attachTags(db, [r])[0] ?? null) : null;
}

/**
 * Crea una noticia (deriva `domain` y `url_canon` de la url, `day` por defecto
 * hoy UTC). IDEMPOTENTE por (url canónica, día): si ya existe un enlace con la
 * misma URL canónica ese día, NO inserta y devuelve el existente con
 * `created: false`. Así el cron nocturno (que re-escanea 24h) es seguro de
 * re-ejecutar y un re-share no genera duplicados.
 */
export function createLink(db: Db, input: CreateLinkInput): { link: LinkWithTags; created: boolean } {
  const day = input.day ?? todayUtc();
  const urlCanon = canonicalUrl(input.url);

  const existing = findByCanonDay(db, urlCanon, day);
  if (existing) return { link: existing, created: false };

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const domain = domainFromUrl(input.url);
  const tx = db.transaction(() => {
    db.query(
      `INSERT INTO links (id, title, url, url_canon, domain, day, summary, sort_rank, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, input.title, input.url, urlCanon, domain, day, input.summary ?? null, input.sortRank ?? 0, now, now);
    setLinkTags(db, id, input.tags ?? []);
  });
  tx();
  // getLink no puede ser null: lo acabamos de insertar en la misma BD.
  return { link: getLink(db, id) as LinkWithTags, created: true };
}

export interface UpdateLinkInput {
  title?: string;
  url?: string;
  day?: string;
  summary?: string | null;
  sortRank?: number;
  /** Si se pasa, reemplaza el conjunto completo de tags del link. */
  tags?: TagInput[];
}

/** Edición parcial. Devuelve el link actualizado, o null si no existe. */
export function updateLink(db: Db, id: string, patch: UpdateLinkInput): LinkWithTags | null {
  const exists = db.query<{ id: string }, [string]>("SELECT id FROM links WHERE id = ?").get(id);
  if (!exists) return null;

  const tx = db.transaction(() => {
    const sets: string[] = [];
    const vals: (string | number | null)[] = [];
    if (patch.title !== undefined) {
      sets.push("title = ?");
      vals.push(patch.title);
    }
    if (patch.url !== undefined) {
      sets.push("url = ?", "domain = ?", "url_canon = ?");
      vals.push(patch.url, domainFromUrl(patch.url), canonicalUrl(patch.url));
    }
    if (patch.day !== undefined) {
      sets.push("day = ?");
      vals.push(patch.day);
    }
    if (patch.summary !== undefined) {
      sets.push("summary = ?");
      vals.push(patch.summary);
    }
    if (patch.sortRank !== undefined) {
      sets.push("sort_rank = ?");
      vals.push(patch.sortRank);
    }
    sets.push("updated_at = ?");
    vals.push(new Date().toISOString());
    db.query(`UPDATE links SET ${sets.join(", ")} WHERE id = ?`).run(...vals, id);

    if (patch.tags !== undefined) {
      db.query("DELETE FROM link_tags WHERE link_id = ?").run(id);
      setLinkTags(db, id, patch.tags);
    }
  });
  tx();
  return getLink(db, id);
}

/** Borra una noticia (cascade en link_tags). Devuelve si existía. */
export function deleteLink(db: Db, id: string): boolean {
  return db.query("DELETE FROM links WHERE id = ?").run(id).changes > 0;
}

/**
 * Backfill de `url_canon` para las filas previas a la migración 002 (las que
 * quedaron NULL). Usa la MISMA canonicalización que la escritura para que el
 * de-dup cubra también el histórico. Idempotente: sólo toca filas con
 * `url_canon IS NULL`, así que es no-op tras la primera ejecución. `OR IGNORE`
 * por si el histórico tuviera dos filas que colapsan a la misma (canon, día):
 * preferimos dejar una sin canonicalizar a abortar el arranque del servidor.
 */
export function backfillUrlCanon(db: Db): void {
  const rows = db
    .query<{ id: string; url: string }, []>("SELECT id, url FROM links WHERE url_canon IS NULL")
    .all();
  if (rows.length === 0) return;
  const upd = db.query("UPDATE OR IGNORE links SET url_canon = ? WHERE id = ?");
  const tx = db.transaction(() => {
    for (const r of rows) upd.run(canonicalUrl(r.url), r.id);
  });
  tx();
}
