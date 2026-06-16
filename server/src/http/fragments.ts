// fragments.ts — el "easter egg" de las fotos de johnny.
//
// Las fotos (PNG) viven en server/assets/photos. NO se sirven como imágenes: se
// transmiten como un "datagrama" XML con los bytes ofuscados (XOR) y en base64,
// para que inspeccionando la red en Chrome NO se vea que son fotos (ni la firma
// PNG, ni un preview de imagen, ni un content-type de imagen). El cliente revierte
// el XOR y arma un data: URL en memoria.
//
// El XOR no es seguridad: es sólo disfraz. La clave es idéntica en el cliente
// (src/lib/api.ts → deobfuscate).
import { readdirSync, readFileSync, existsSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { createHash } from "node:crypto";

// server/src/http/ → server/assets/photos
const PHOTOS_DIR = resolve(import.meta.dir, "../../assets/photos");

/** Clave de ofuscación XOR — DEBE coincidir con la del cliente (api.ts). */
export const XOR_KEY = "netfeed::silverhand::soulkiller";

export interface PhotoEntry {
  /** Id opaco (no revela el nombre en la URL del fragmento). */
  id: string;
  /** Nombre legible (lo que `ls ~/photos` muestra en el VFS). */
  name: string;
  /** Tamaño en bytes del PNG en disco. */
  bytes: number;
}

function idFor(name: string): string {
  return createHash("sha256").update(name).digest("hex").slice(0, 16);
}

/** Lista las fotos disponibles (PNG en el drop-zone), ordenadas por nombre. */
export function listPhotos(): PhotoEntry[] {
  if (!existsSync(PHOTOS_DIR)) return [];
  return readdirSync(PHOTOS_DIR)
    .filter((f) => /\.png$/i.test(f))
    .sort()
    .map((name) => ({
      id: idFor(name),
      name,
      bytes: statSync(resolve(PHOTOS_DIR, name)).size,
    }));
}

function fileForId(id: string): string | null {
  const hit = listPhotos().find((p) => p.id === id);
  return hit ? resolve(PHOTOS_DIR, hit.name) : null;
}

/** XOR byte-a-byte con la clave repetida (reversible). */
function xorBytes(buf: Uint8Array): Uint8Array {
  const key = new TextEncoder().encode(XOR_KEY);
  const out = new Uint8Array(buf.length);
  for (let i = 0; i < buf.length; i += 1) out[i] = buf[i]! ^ key[i % key.length]!;
  return out;
}

const escXml = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Datagrama XML con los bytes ofuscados (XOR) y en base64. Sin pista de imagen:
 *  mime=application/octet-stream, codec=b64x. Devuelve null si el id no existe. */
export function fragmentXml(id: string): string | null {
  const file = fileForId(id);
  if (!file) return null;
  const raw = readFileSync(file);
  const payload = Buffer.from(xorBytes(raw)).toString("base64");
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<datagram xmlns="urn:mikoshi:netfeed:shard" rev="1">',
    `  <node id="${escXml(id)}" codec="b64x" mime="application/octet-stream" len="${raw.length}">`,
    `    <shard>${payload}</shard>`,
    "  </node>",
    "</datagram>",
  ].join("\n");
}
