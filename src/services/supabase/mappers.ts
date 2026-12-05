/* ------------- de filas de Postgres a objetos del dominio ------------- *
 *  Módulo puro y sin dependencias: no importa el cliente de Supabase, así que
 *  se puede ejercitar con filas de mentira desde los tests sin levantar nada.
 * --------------------------------------------------------------------- */

import type { Album, CameraMode, Member, PhotoEntry } from '@/types/domain';

export type Row = Record<string, unknown>;

export function text(v: unknown, fallback = ''): string { return typeof v === 'string' ? v : fallback; }
/** Los carretes anteriores a la migración 004 no traen el campo: eran de cámara trasera. */
export function camera(v: unknown): CameraMode { return v === 'frontal' || v === 'libre' ? v : 'trasera'; }
export function rows(v: unknown): Row[] { return Array.isArray(v) ? v.filter((x): x is Row => !!x && typeof x === 'object') : []; }
/** El instante que da el servidor, o null si la columna viene vacía. */
export function moment(v: unknown): number | null {
  const parsed = Date.parse(text(v));
  return Number.isNaN(parsed) ? null : parsed;
}

/* ----------------------------- rutas -------------------------------- */

/** Extensiones que pueden llevar las fotos del bucket. Las viejas son `jpg`. */
const EXT_RE = /\.(jpe?g|webp)$/i;

/** Dónde vive una foto recién revelada. El nombre lleva el id de captura. */
export function photoPathFor(albumId: string, captureId: string, ext: string): string {
  return `albums/${albumId}/photos/${captureId}.${ext}`;
}

/**
 * Dónde vive la miniatura de una foto.
 *
 * Se deduce del nombre en vez de guardarse en la base: no hace falta columna
 * nueva ni migración, y las fotos de antes de que existieran las miniaturas
 * simplemente no tienen archivo ahí. Quien la pida y no la encuentre se queda
 * con la foto grande.
 *
 * Conserva la extensión del original, que es lo que distingue una foto nueva
 * (`.webp`) de una de antes de la migración (`.jpg`). La ruta sigue colgando
 * de `albums/<id>/photos/`, que es lo único que miran las políticas de
 * almacenamiento: se sube y se lee con las reglas de siempre.
 */
export function thumbPathFor(storagePath: string): string {
  return storagePath.replace(EXT_RE, (ext) => `-thumb${ext}`);
}

/* --------------------------- miembros y fotos ------------------------ */

export function mapMember(row: Row): Member {
  const profile = (row.profile && typeof row.profile === 'object' ? row.profile : {}) as Row;
  return {
    uid: text(row.user_id ?? row.uid),
    name: text(profile.name ?? row.name, 'Participante'),
    at: moment(row.joined_at ?? row.at) ?? Date.now(),
  };
}

/**
 * El nombre del autor sale de la lista de miembros, no de un join por foto.
 *
 * Antes cada fila de `photos` venía con su `profiles(name)` pegado: en un
 * carrete de treinta fotos de la misma persona, el mismo nombre treinta veces.
 * Quien disparó sigue siendo miembro —de un carrete activo no se puede salir—,
 * así que el nombre ya está en la respuesta una sola vez.
 */
export function mapPhoto(row: Row, names: Map<string, string>): PhotoEntry {
  const uid = text(row.user_id);
  const at = moment(row.created_at) ?? Date.now();
  return {
    id: text(row.id),
    uid,
    name: names.get(uid) ?? 'Participante',
    at,
    // Las fotos anteriores a la columna no tienen hora de disparo: la de
    // llegada es la mejor aproximación que hay.
    capturedAt: moment(row.captured_at) ?? at,
    film: text(row.film, 'desechable'),
    storagePath: text(row.storage_path),
    captureId: text(row.client_capture_id) || text(row.id),
  };
}

/** Ordena la tira como se disparó: por hora de llegada al servidor. */
export function sortStrip(list: PhotoEntry[]): PhotoEntry[] {
  return list.slice().sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
}

/**
 * Añade una página de la tira a lo que ya hay.
 *
 * Descarta lo que ya estuviera, por id y por id de captura. Los dos hacen
 * falta: el id repetido aparece si una página se pide dos veces (un doble toque
 * en "ver más"), y el id de captura es lo que empareja la copia optimista de un
 * disparo propio con la fila que devuelve el servidor. Sin esa segunda
 * comprobación, la misma fotografía se vería dos veces en la tira.
 */
export function mergeStrip(current: PhotoEntry[], page: PhotoEntry[]): PhotoEntry[] {
  const ids = new Set(current.map((p) => p.id));
  const captures = new Set(current.map((p) => p.captureId).filter(Boolean));
  const nuevas = page.filter((p) => !ids.has(p.id) && !(p.captureId && captures.has(p.captureId)));
  return nuevas.length ? sortStrip([...current, ...nuevas]) : current;
}

/**
 * Añade una página de carretes a los que ya hay, descartando los repetidos.
 *
 * Es el `mergeStrip` de la lista de inicio, y hace falta por un motivo que la
 * tira no tiene: las fotos solo se añaden AL FINAL, pero los carretes entran
 * POR ARRIBA —la lista va por fecha de creación descendente—, así que crear uno
 * entre dos páginas desplaza todo lo demás y la misma ficha puede llegar dos
 * veces. A diferencia de la tira, aquí no hay que reordenar: cada página viene
 * ya ordenada y la siguiente va detrás de la anterior.
 */
export function mergeAlbums(current: Album[], page: Album[]): Album[] {
  const vistos = new Set(current.map((a) => a.id));
  const nuevos = page.filter((a) => a.id && !vistos.has(a.id));
  return nuevos.length ? [...current, ...nuevos] : current;
}

/* ----------------------------- carretes ------------------------------ */

/** Los ajustes comunes a la ficha completa y a la fila de la lista. */
export function mapSettings(row: Row) {
  return {
    id: text(row.id), code: text(row.code), name: text(row.name), description: text(row.description),
    revealAt: Date.parse(text(row.reveal_at)), limit: Number(row.photo_limit ?? 30), film: text(row.film, 'libre'),
    allowIncomplete: row.allow_incomplete !== false, requirePhotoToView: row.require_photo_to_view === true,
    dateStamp: text(row.date_stamp, 'clasico'), camera: camera(row.camera),
    ownerUid: text(row.owner_id),
    createdAt: moment(row.created_at) ?? Date.now(), deletedAt: moment(row.deleted_at),
    coverPath: text(row.cover_path) || null,
  };
}

function countsOf(raw: unknown): Record<string, number> {
  const counts: Record<string, number> = {};
  if (raw && typeof raw === 'object') {
    for (const [uid, n] of Object.entries(raw as Row)) counts[uid] = Number(n) || 0;
  }
  return counts;
}

/**
 * Una fila de `albums_overview()` o de `album_detail()`: contadores en vez de
 * fotos. Los dos devuelven la misma forma a propósito, para que la lista y la
 * ficha se construyan con el mismo código.
 *
 * `index` llega vacío: las fotos se piden aparte y paginadas.
 */
export function mapOverview(row: Row, cover: string | null): Album {
  return {
    ...mapSettings(row),
    ownerName: text(row.owner_name, 'Propietario'),
    cover,
    members: rows(row.members).map(mapMember),
    counts: countsOf(row.photo_counts),
    index: [],
    total: Number(row.photo_total ?? 0),
  };
}
