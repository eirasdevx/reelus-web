/* ------------------------------------------------------------------ *
 *  REGLAS DE LO LOCAL — sin dependencias, para poder probarlas solas
 *
 *  · `normalizeAlbumName`: `TextRules.NormalizeName` de la app (1-60
 *    caracteres, sin caracteres de control, espacios colapsados).
 *  · `deriveCaptureId`: el id de captura con el que una foto de la galería
 *    entra en un carrete compartido. Sale de la foto Y del carrete, como
 *    `CarretesClient.DeriveCaptureId` en Android: subir la misma foto dos
 *    veces al mismo carrete nunca la duplica (el servidor resuelve el
 *    conflicto), y subirla a dos carretes distintos no choca, porque el id de
 *    la fila en Postgres ES el id de captura.
 * ------------------------------------------------------------------ */

export const ALBUM_NAME_MAX = 60;

const CONTROL = /[\u0000-\u001F\u007F-\u009F]/;

/** El nombre limpio, o `null` si no vale. */
export function normalizeAlbumName(raw: string, max = ALBUM_NAME_MAX): string | null {
  if (typeof raw !== 'string') return null;
  const name = raw.replace(/\s+/g, ' ').trim();
  if (!name || name.length > max || CONTROL.test(name)) return null;
  return name;
}

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

/** uuid v5 (derivado por nombre) a partir de SHA-256 de la foto local y el carrete. */
export async function deriveCaptureId(localPhotoId: string, albumId: string): Promise<string> {
  const plain = (id: string) => id.replace(/-/g, '').toLowerCase();
  const data = new TextEncoder().encode(`reelus-capture:${plain(localPhotoId)}:${plain(albumId)}`);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data)).slice(0, 16);
  digest[6] = (digest[6] & 0x0f) | 0x50; // versión 5
  digest[8] = (digest[8] & 0x3f) | 0x80; // variante RFC 4122
  const h = hex(digest);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
