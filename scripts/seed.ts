#!/usr/bin/env bun
/**
 * Seed de DESARROLLO — rellena la BD con noticias y tags de ejemplo para poder
 * ver la portada con datos. Detrás de un flag: se niega en producción salvo
 * `--force`. Escribe en la BD configurada por DB_PATH/DATA_DIR (igual que el
 * servidor), reutilizando los repos (no SQL crudo).
 *
 * Uso:
 *   bun run seed                 # siembra la BD de dev (data/links.sqlite)
 *   DB_PATH=/tmp/x.sqlite bun run seed
 *   bun run seed --force         # permite sembrar aunque NODE_ENV=production
 */
import { db } from "../server/db";
import { createLink, listDays } from "../server/src/persistence/linksRepo";

const force = process.argv.includes("--force");
if (process.env.NODE_ENV === "production" && !force) {
  console.error("Negado: NODE_ENV=production. Usa --force si de verdad lo quieres.");
  process.exit(1);
}

// Días relativos a hoy (UTC) para que la portada siempre tenga contenido fresco.
function dayOffset(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

// Paleta de tags coherente con los tokens de diseño (theme.tokens.css).
const T = {
  ai: { label: "AI", color: "#5eead4", glyph: "✦" },
  rust: { label: "Rust", color: "#ff5a72", glyph: "▲" },
  web: { label: "Web", color: "#67e8f9", glyph: "◇" },
  sec: { label: "Security", color: "#facc15", glyph: "⚠" },
  db: { label: "Databases", color: "#f0abfc", glyph: "▘" },
  os: { label: "Systems", color: "#86efac", glyph: "◈" },
};

interface SeedItem {
  title: string;
  url: string;
  summary?: string;
  tags: { label: string; color: string; glyph: string }[];
}

const DROPS: { day: string; items: SeedItem[] }[] = [
  {
    day: dayOffset(0),
    items: [
      {
        title: "Bun 2.0: el runtime de JS que quiere comerse a Node",
        url: "https://bun.sh/blog/bun-v2.0",
        summary: "Arranque más rápido, compat de Node casi total y un bundler integrado.",
        tags: [T.web],
      },
      {
        title: "Por qué SQLite es la base de datos más desplegada del mundo",
        url: "https://www.sqlite.org/mostdeployed.html",
        tags: [T.db, T.os],
      },
      {
        title: "Async Rust ha madurado: lo que cambió en 2026",
        url: "https://blog.rust-lang.org/2026/async-update",
        summary: "Stabilización de async traits y mejoras en los ejecutores.",
        tags: [T.rust],
      },
      {
        title: "Modelos pequeños en el borde: inferencia en una Jetson",
        url: "https://example.com/edge-llm-jetson",
        tags: [T.ai, T.os],
      },
    ],
  },
  {
    day: dayOffset(1),
    items: [
      {
        title: "Una vulnerabilidad en libxml lleva 8 años escondida",
        url: "https://example.com/libxml-cve-2026",
        summary: "Desbordamiento en el parser de entidades; parche disponible.",
        tags: [T.sec, T.os],
      },
      {
        title: "Preact 11: signals por defecto y menos kilobytes",
        url: "https://preactjs.com/blog/preact-11",
        tags: [T.web],
      },
      {
        title: "Embeddings locales con un índice vectorial en SQLite",
        url: "https://example.com/sqlite-vector-search",
        tags: [T.ai, T.db],
      },
    ],
  },
  {
    day: dayOffset(3),
    items: [
      {
        title: "Escribiendo un kernel de juguete en Rust, capítulo 12",
        url: "https://os.phil-opp.com/",
        tags: [T.rust, T.os],
      },
      {
        title: "Hono: el framework HTTP que corre en todos los runtimes",
        url: "https://hono.dev/",
        summary: "Edge, Bun, Node, Deno — la misma app, el mismo router.",
        tags: [T.web],
      },
    ],
  },
];

let count = 0;
for (const drop of DROPS) {
  // sort_rank ascendente respeta el orden de la lista dentro del día.
  drop.items.forEach((item, i) => {
    createLink(db, {
      title: item.title,
      url: item.url,
      day: drop.day,
      sortRank: i,
      ...(item.summary ? { summary: item.summary } : {}),
      tags: item.tags,
    });
    count++;
  });
}

console.log(`Sembradas ${count} noticias en ${DROPS.length} días: ${listDays(db).join(", ")}`);
