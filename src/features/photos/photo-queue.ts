/* ------------------------- la cola de disparos ------------------------ *
 *  UNA FOTOGRAFÍA NO SE PIERDE NUNCA.
 *
 *  Al disparar, lo PRIMERO que ocurre es que los bytes revelados se guardan
 *  aquí, en IndexedDB, con un identificador propio. Solo después se intenta
 *  subir. Si no hay cobertura, si Supabase no responde, si la persona cierra la
 *  app en mitad de la subida o si el móvil se queda sin batería, la foto sigue
 *  en el dispositivo y se reintenta al volver: al arrancar la app, cuando el
 *  navegador avisa de que hay red otra vez y cada vez que se vuelve a la
 *  pantalla.
 *
 *  POR QUÉ INDEXEDDB Y NO localStorage: localStorage guarda cadenas, así que
 *  habría que meter la foto en base64 (un tercio más de bytes) y cabe entre 5 y
 *  10 MB en total —dos o tres fotos—. IndexedDB guarda Blobs tal cual y su
 *  cupo se mide en cientos de megas.
 *
 *  POR QUÉ NO DEPENDE DE BACKGROUND SYNC: esa API no existe en iOS, que es
 *  justo donde más gente usará esto en una fiesta. Se usa como mejora si está
 *  disponible (`sw.js` no la necesita), pero la recuperación real la hace la
 *  propia app al abrirse.
 *
 *  EL IDENTIFICADOR. `clientCaptureId` se genera ANTES del primer intento y no
 *  cambia en ningún reintento. Es el nombre del archivo en Storage y la clave
 *  única de la fila en Postgres, así que subir dos veces la misma foto —porque
 *  se perdió la respuesta y el cliente creyó que había fallado— no crea una
 *  segunda fotografía: crea un conflicto que el servidor resuelve devolviendo
 *  la que ya existía.
 * --------------------------------------------------------------------- */

import { logEvent } from '@/services/observability/log';
import { belongsToUser } from './queue-policy';

const DB_NAME = 'carretazo';
const DB_VERSION = 1;
const STORE = 'cola-fotos';

export type QueueStatus = 'pending' | 'uploading' | 'uploaded' | 'failed';

export type PendingPhoto = {
  /** Clave primaria. El mismo uuid en todos los reintentos. */
  clientCaptureId: string;
  albumId: string;
  userId: string;
  /** Cuándo se disparó, según el reloj del dispositivo. */
  capturedAt: number;
  film: string;
  /** `webp` o `jpg`: decide la extensión del archivo en Storage. */
  ext: 'webp' | 'jpg';
  mime: string;
  blob: Blob;
  thumbBlob: Blob | null;
  status: QueueStatus;
  retryCount: number;
  createdAt: number;
  /** A partir de cuándo tiene sentido volver a intentarlo (espera creciente). */
  nextAttemptAt: number;
  /** Último motivo del fallo, en texto corto y sin datos sensibles. */
  lastError: string | null;
};

/* --------------------------- apertura ------------------------------ */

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
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'clientCaptureId' });
        store.createIndex('albumId', 'albumId', { unique: false });
        store.createIndex('userId', 'userId', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    // En navegación privada de Firefox y en algunos WebView, abrir lanza o se
    // bloquea. Sin cola la app sigue funcionando: solo pierde el respaldo.
    request.onerror = () => { logEvent('photo_queue_unavailable', { motivo: 'open_error' }); resolve(null); };
    request.onblocked = () => resolve(null);
  });
  return dbPromise;
}

/** ¿Hay dónde guardar? Si no, quien llame tiene que avisar de que no hay red de seguridad. */
export async function queueAvailable(): Promise<boolean> {
  return (await openDb()) !== null;
}

function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  return openDb().then((db) => {
    if (!db) return null;
    return new Promise<T | null>((resolve) => {
      let tx: IDBTransaction;
      try { tx = db.transaction(STORE, mode); }
      catch { resolve(null); return; }
      let result: T | null = null;
      const request = work(tx.objectStore(STORE));
      request.onsuccess = () => { result = request.result; };
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => {
        // QuotaExceededError llega por aquí: el dispositivo está lleno.
        const name = tx.error?.name ?? 'error';
        logEvent(name === 'QuotaExceededError' ? 'quota_exceeded' : 'photo_queue_failed', { paso: mode, error: name });
        resolve(null);
      };
      tx.onabort = () => resolve(null);
    });
  });
}

/* --------------------------- operaciones ---------------------------- */

/**
 * Mete una foto en la cola. Devuelve `false` si NO se pudo guardar, y entonces
 * quien llama tiene que decirlo claramente: sin cola, un fallo de subida sí
 * pierde la fotografía.
 */
export async function enqueue(photo: PendingPhoto): Promise<boolean> {
  const saved = await run('readwrite', (store) => store.put(photo) as IDBRequest<IDBValidKey>);
  if (saved === null) return false;
  logEvent('photo_queued', { albumId: photo.albumId, bytes: photo.blob.size, ext: photo.ext });
  return true;
}

export async function allPending(userId?: string): Promise<PendingPhoto[]> {
  const list = await run<PendingPhoto[]>('readonly', (store) => store.getAll() as IDBRequest<PendingPhoto[]>);
  if (!list) return [];
  // Las que se quedaron marcadas como 'uploading' son de una sesión que se
  // cerró a media subida: vuelven a estar pendientes.
  return list
    .filter((item) => belongsToUser(item, userId))
    .filter((item) => item.status !== 'uploaded')
    .sort((a, b) => a.capturedAt - b.capturedAt);
}

export async function pendingFor(albumId: string, userId?: string): Promise<PendingPhoto[]> {
  return (await allPending(userId)).filter((item) => item.albumId === albumId);
}

export async function countPending(userId?: string): Promise<number> {
  return (await allPending(userId)).length;
}

export async function remove(clientCaptureId: string): Promise<void> {
  await run('readwrite', (store) => store.delete(clientCaptureId) as unknown as IDBRequest<undefined>);
}

/** Guarda el nuevo estado de un intento sin tocar los bytes. */
export async function update(clientCaptureId: string, patch: Partial<PendingPhoto>): Promise<void> {
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    let tx: IDBTransaction;
    try { tx = db.transaction(STORE, 'readwrite'); }
    catch { resolve(); return; }
    const store = tx.objectStore(STORE);
    const request = store.get(clientCaptureId) as IDBRequest<PendingPhoto | undefined>;
    request.onsuccess = () => {
      const current = request.result;
      if (current) store.put({ ...current, ...patch });
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
    tx.onabort = () => resolve();
  });
}

/** Tira todo lo pendiente de esta persona, sin tocar fotos locales de otras cuentas. */
export async function clearUserQueue(userId: string): Promise<void> {
  for (const item of await allPending(userId)) await remove(item.clientCaptureId);
}

/** Tira lo pendiente de un carrete que ya no existe: no hay dónde subirlo. */
export async function dropAlbum(albumId: string, userId?: string): Promise<void> {
  for (const item of await pendingFor(albumId, userId)) await remove(item.clientCaptureId);
}
