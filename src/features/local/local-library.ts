/* ------------------------------------------------------------------ *
 *  LA GALERÍA Y LOS CARRETES LOCALES — `PhotoLibraryService` y
 *  `AlbumService` de la app móvil, sobre IndexedDB
 *
 *  Todo esto vive SOLO en este dispositivo y nunca se sube solo: una foto
 *  sale de aquí únicamente cuando alguien la elige para un carrete
 *  compartido. Borrar un álbum local quita el álbum y sus enlaces, nunca las
 *  fotos; borrar una foto la quita de la galería y de todos los álbumes.
 *
 *  CUATRO ALMACENES, como las tablas y carpetas de la app:
 *    · `fotos`    metadatos (película, objetivo, estilo, medidas…). Listar la
 *                 galería no carga ni un byte de imagen.
 *    · `archivos` los Blobs: `<id>:foto`, `<id>:mini` y `<id>:original`.
 *    · `albumes`  nombre, fechas y portada elegida.
 *    · `enlaces`  qué foto está en qué álbum.
 *
 *  Es la misma base para quien entra con cuenta y quien entra sin ella:
 *  igual que en el móvil, lo local es del dispositivo y no de la sesión.
 * ------------------------------------------------------------------ */

import { logEvent } from '@/services/observability/log';
import { normalizeAlbumName } from './local-rules';

const DB_NAME = 'reelus-local';
const DB_VERSION = 1;
const PHOTOS = 'fotos';
const FILES = 'archivos';
const ALBUMS = 'albumes';
const LINKS = 'enlaces';

export type LocalPhoto = {
  id: string;
  createdAt: number;
  filmId: string;
  lensId: string;
  styleId: string;
  intensity: number;
  width: number;
  height: number;
  size: number;
  ext: 'webp' | 'jpg';
  mime: string;
  hasOriginal: boolean;
};

export type LocalAlbum = { id: string; name: string; createdAt: number; updatedAt: number; coverPhotoId: string | null };
export type LocalAlbumSummary = { album: LocalAlbum; count: number; coverPhotoId: string | null };

type Link = { key: string; albumId: string; photoId: string; addedAt: number };
type FileRow = { key: string; blob: Blob };
export type FileKind = 'foto' | 'mini' | 'original';

/* --------------------------- avisos de cambio ---------------------- */

const listeners = new Set<() => void>();

/** Cualquier cambio en la galería o en los álbumes. Devuelve cómo darse de baja. */
export function subscribeLocal(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function changed(): void {
  for (const listener of listeners) listener();
}

/* ------------------------------ apertura --------------------------- */

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') { resolve(null); return; }
    let request: IDBOpenDBRequest;
    try { request = indexedDB.open(DB_NAME, DB_VERSION); }
    catch { resolve(null); return; }

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(PHOTOS)) db.createObjectStore(PHOTOS, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(FILES)) db.createObjectStore(FILES, { keyPath: 'key' });
      if (!db.objectStoreNames.contains(ALBUMS)) db.createObjectStore(ALBUMS, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(LINKS)) {
        const links = db.createObjectStore(LINKS, { keyPath: 'key' });
        links.createIndex('albumId', 'albumId', { unique: false });
        links.createIndex('photoId', 'photoId', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => { logEvent('local_db_unavailable', {}); resolve(null); };
    request.onblocked = () => resolve(null);
  });
  return dbPromise;
}

async function db(): Promise<IDBDatabase> {
  const conn = await openDb();
  if (!conn) throw new Error('Este navegador no deja guardar fotos en el dispositivo (¿modo privado?).');
  return conn;
}

const req = <T>(r: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });

/** Una transacción entera: o se escribe todo o nada. */
function tx(conn: IDBDatabase, stores: string[], mode: IDBTransactionMode, work: (t: IDBTransaction) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const t = conn.transaction(stores, mode);
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error ?? new Error('Transacción cancelada'));
    work(t);
  });
}

const fileKey = (id: string, kind: FileKind) => `${id}:${kind}`;
const linkKey = (albumId: string, photoId: string) => `${albumId}:${photoId}`;

/** ¿Se puede guardar en el dispositivo? Sin IndexedDB la galería no existe. */
export async function localAvailable(): Promise<boolean> {
  return (await openDb()) !== null;
}

/* =============================== FOTOS ============================= */

export type NewLocalPhoto = {
  blob: Blob;
  thumb: Blob | null;
  original: Blob | null;
  ext: 'webp' | 'jpg';
  mime: string;
  width: number;
  height: number;
  filmId: string;
  lensId: string;
  styleId: string;
  intensity: number;
  createdAt: number;
};

/** Guarda una foto revelada con su miniatura (y el original si se pide), todo junto. */
export async function savePhoto(input: NewLocalPhoto): Promise<LocalPhoto> {
  const conn = await db();
  const photo: LocalPhoto = {
    id: crypto.randomUUID(),
    createdAt: input.createdAt,
    filmId: input.filmId,
    lensId: input.lensId,
    styleId: input.styleId,
    intensity: input.intensity,
    width: input.width,
    height: input.height,
    size: input.blob.size,
    ext: input.ext,
    mime: input.mime,
    hasOriginal: input.original !== null,
  };
  await tx(conn, [PHOTOS, FILES], 'readwrite', (t) => {
    const files = t.objectStore(FILES);
    files.put({ key: fileKey(photo.id, 'foto'), blob: input.blob } satisfies FileRow);
    if (input.thumb) files.put({ key: fileKey(photo.id, 'mini'), blob: input.thumb } satisfies FileRow);
    if (input.original) files.put({ key: fileKey(photo.id, 'original'), blob: input.original } satisfies FileRow);
    t.objectStore(PHOTOS).put(photo);
  });
  changed();
  return photo;
}

/** Toda la galería, la más reciente primero. Solo metadatos. */
export async function listPhotos(): Promise<LocalPhoto[]> {
  const conn = await openDb();
  if (!conn) return [];
  const all = await req(conn.transaction(PHOTOS).objectStore(PHOTOS).getAll() as IDBRequest<LocalPhoto[]>);
  return all.sort((a, b) => b.createdAt - a.createdAt);
}

export async function getPhoto(id: string): Promise<LocalPhoto | null> {
  const conn = await openDb();
  if (!conn) return null;
  return (await req(conn.transaction(PHOTOS).objectStore(PHOTOS).get(id) as IDBRequest<LocalPhoto | undefined>)) ?? null;
}

/** Los bytes de una foto. La miniatura cae a la foto grande si no existe. */
export async function getFile(id: string, kind: FileKind): Promise<Blob | null> {
  const conn = await openDb();
  if (!conn) return null;
  const store = conn.transaction(FILES).objectStore(FILES);
  const row = await req(store.get(fileKey(id, kind)) as IDBRequest<FileRow | undefined>);
  if (row) return row.blob;
  if (kind === 'mini') return getFile(id, 'foto');
  return null;
}

/** La quita de la galería, de todos los álbumes y de las portadas. */
export async function deletePhoto(id: string): Promise<void> {
  const conn = await db();
  await tx(conn, [PHOTOS, FILES, LINKS, ALBUMS], 'readwrite', (t) => {
    t.objectStore(PHOTOS).delete(id);
    const files = t.objectStore(FILES);
    for (const kind of ['foto', 'mini', 'original'] as FileKind[]) files.delete(fileKey(id, kind));

    const links = t.objectStore(LINKS);
    const byPhoto = links.index('photoId').getAllKeys(id);
    byPhoto.onsuccess = () => { for (const key of byPhoto.result) links.delete(key); };

    const albums = t.objectStore(ALBUMS);
    const all = albums.getAll();
    all.onsuccess = () => {
      for (const album of all.result as LocalAlbum[]) {
        if (album.coverPhotoId === id) albums.put({ ...album, coverPhotoId: null });
      }
    };
  });
  changed();
}

/* ============================== ÁLBUMES ============================ */

/** Los álbumes con su número de fotos y su portada (la elegida o la última añadida). */
export async function listAlbums(): Promise<LocalAlbumSummary[]> {
  const conn = await openDb();
  if (!conn) return [];
  const t = conn.transaction([ALBUMS, LINKS]);
  const [albums, links] = await Promise.all([
    req(t.objectStore(ALBUMS).getAll() as IDBRequest<LocalAlbum[]>),
    req(t.objectStore(LINKS).getAll() as IDBRequest<Link[]>),
  ]);
  return albums
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map((album) => {
      const mine = links.filter((l) => l.albumId === album.id).sort((a, b) => b.addedAt - a.addedAt);
      return { album, count: mine.length, coverPhotoId: album.coverPhotoId ?? mine[0]?.photoId ?? null };
    });
}

export async function getAlbum(id: string): Promise<LocalAlbum | null> {
  const conn = await openDb();
  if (!conn) return null;
  return (await req(conn.transaction(ALBUMS).objectStore(ALBUMS).get(id) as IDBRequest<LocalAlbum | undefined>)) ?? null;
}

function validName(name: string): string {
  const clean = normalizeAlbumName(name);
  if (!clean) throw new Error('Nombre no válido (1-60 caracteres, sin caracteres de control).');
  return clean;
}

export async function createAlbum(name: string): Promise<LocalAlbum> {
  const conn = await db();
  const now = Date.now();
  const album: LocalAlbum = { id: crypto.randomUUID(), name: validName(name), createdAt: now, updatedAt: now, coverPhotoId: null };
  await tx(conn, [ALBUMS], 'readwrite', (t) => { t.objectStore(ALBUMS).put(album); });
  changed();
  return album;
}

async function patchAlbum(id: string, patch: Partial<LocalAlbum>): Promise<void> {
  const conn = await db();
  await tx(conn, [ALBUMS], 'readwrite', (t) => {
    const store = t.objectStore(ALBUMS);
    const get = store.get(id);
    get.onsuccess = () => {
      const album = get.result as LocalAlbum | undefined;
      if (album) store.put({ ...album, ...patch, updatedAt: Date.now() });
    };
  });
  changed();
}

export async function renameAlbum(id: string, name: string): Promise<void> {
  await patchAlbum(id, { name: validName(name) });
}

/** Solo una foto que esté en el álbum puede ser su portada. */
export async function setAlbumCover(albumId: string, photoId: string): Promise<void> {
  const conn = await db();
  const link = await req(conn.transaction(LINKS).objectStore(LINKS).getKey(linkKey(albumId, photoId)));
  if (link === undefined) throw new Error('La foto no pertenece al álbum.');
  await patchAlbum(albumId, { coverPhotoId: photoId });
}

/** Añade las fotos que existan y no estuvieran ya. Devuelve cuántas ha añadido. */
export async function addPhotosToAlbum(albumId: string, photoIds: string[]): Promise<number> {
  const conn = await db();
  let added = 0;
  const now = Date.now();
  await tx(conn, [ALBUMS, PHOTOS, LINKS], 'readwrite', (t) => {
    const photos = t.objectStore(PHOTOS);
    const links = t.objectStore(LINKS);
    for (const photoId of new Set(photoIds)) {
      const exists = photos.getKey(photoId);
      exists.onsuccess = () => {
        if (exists.result === undefined) return;
        const key = linkKey(albumId, photoId);
        const linked = links.getKey(key);
        linked.onsuccess = () => {
          if (linked.result !== undefined) return;
          links.put({ key, albumId, photoId, addedAt: now } satisfies Link);
          added++;
        };
      };
    }
    const albums = t.objectStore(ALBUMS);
    const get = albums.get(albumId);
    get.onsuccess = () => {
      const album = get.result as LocalAlbum | undefined;
      if (album) albums.put({ ...album, updatedAt: now });
    };
  });
  changed();
  return added;
}

export async function removePhotoFromAlbum(albumId: string, photoId: string): Promise<void> {
  const conn = await db();
  await tx(conn, [ALBUMS, LINKS], 'readwrite', (t) => {
    t.objectStore(LINKS).delete(linkKey(albumId, photoId));
    const albums = t.objectStore(ALBUMS);
    const get = albums.get(albumId);
    get.onsuccess = () => {
      const album = get.result as LocalAlbum | undefined;
      if (album && album.coverPhotoId === photoId) albums.put({ ...album, coverPhotoId: null });
    };
  });
  changed();
}

/** Quita el álbum y sus enlaces. Las fotos se quedan en la galería. */
export async function deleteAlbum(albumId: string): Promise<void> {
  const conn = await db();
  await tx(conn, [ALBUMS, LINKS], 'readwrite', (t) => {
    t.objectStore(ALBUMS).delete(albumId);
    const links = t.objectStore(LINKS);
    const keys = links.index('albumId').getAllKeys(albumId);
    keys.onsuccess = () => { for (const key of keys.result) links.delete(key); };
  });
  changed();
}

/** Las fotos del álbum, la última añadida primero. */
export async function albumPhotos(albumId: string): Promise<LocalPhoto[]> {
  const conn = await openDb();
  if (!conn) return [];
  // Las dos lecturas se piden a la vez: esperar a una para pedir la otra dentro
  // de la misma transacción falla en los Safari que la cierran entre medias.
  const t = conn.transaction([LINKS, PHOTOS]);
  const [links, photos] = await Promise.all([
    req(t.objectStore(LINKS).index('albumId').getAll(albumId) as IDBRequest<Link[]>),
    req(t.objectStore(PHOTOS).getAll() as IDBRequest<LocalPhoto[]>),
  ]);
  const byId = new Map(photos.map((p) => [p.id, p]));
  return links
    .sort((a, b) => b.addedAt - a.addedAt)
    .map((l) => byId.get(l.photoId))
    .filter((p): p is LocalPhoto => !!p);
}

/** Borra la galería y los álbumes locales de este dispositivo. */
export async function clearLocal(): Promise<void> {
  const conn = await db();
  await tx(conn, [PHOTOS, FILES, ALBUMS, LINKS], 'readwrite', (t) => {
    for (const store of [PHOTOS, FILES, ALBUMS, LINKS]) t.objectStore(store).clear();
  });
  changed();
}
