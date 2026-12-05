import { supabase } from './client';
import { COVER_TTL, PHOTO_TTL, forgetSigned, signedUrl, signedUrls } from './signed-url';
import { track } from './dev-metrics';
import type { Album, AlbumSettings, Identity, PhotoEntry } from '@/types/domain';
import type { PendingPhoto } from '@/features/photos/photo-queue';
import { logEvent } from '@/services/observability/log';
import { recordUpload } from '@/services/observability/metrics';
import {
  mapOverview, mapPhoto, moment, photoPathFor, rows, sortStrip, text, thumbPathFor, type Row,
} from './mappers';

export { photoPathFor, thumbPathFor } from './mappers';

/** Cuántas fotos trae cada página de la tira. */
export const PHOTO_PAGE = 40;

/** Cuántos carretes trae cada página de la lista de inicio. */
export const ALBUM_PAGE = 20;

/* SIGUE EN 3 A PROPÓSITO, aunque la migración 010 publique la 4.
 *
 * Si se subiera aquí, la app se negaría a arrancar hasta tener la 010 aplicada;
 * y la 010 no se puede aplicar hasta que el cliente sepa usar
 * `album_storage_paths()`. Las dos condiciones a la vez son un despliegue
 * imposible: cada una espera a la otra.
 *
 * Se rompe por el lado del cliente. Este sabe hablar con los dos backends
 * —`albumStoragePaths` prueba la función nueva y, solo si no existe, lee la
 * tabla como antes—, así que se puede desplegar primero y aplicar la migración
 * después, sin ventana de app rota.
 *
 * CUÁNDO SUBIRLA A 4: cuando la 010 esté aplicada en producción. A partir de
 * ahí, `rutasPorTabla` y este comentario sobran, y exigir la 4 es lo que impide
 * que alguien relance `schema.sql` —que todavía describe el estado anterior— y
 * reabra la fuga de metadatos sin que nadie se entere. */
export const REQUIRED_SCHEMA_VERSION = 3;
const REQUIRED_CAPABILITIES = [
  'albums_overview:v2',
  'album_detail:v1',
  'album_photos:v1',
  'join_album:jsonb',
  'upload_photo:capture_id:v1',
] as const;

type SchemaCheck = {
  ok?: unknown;
  schema_version?: unknown;
  capabilities?: unknown;
};

export class BackendCompatibilityError extends Error {
  constructor(message = 'El backend de Supabase está desactualizado. Ejecuta supabase/schema.sql antes de usar esta versión de la app.') {
    super(message);
    this.name = 'BackendCompatibilityError';
  }
}

function isBackendIncompatibleRpcError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return error.code === 'PGRST202'
    || /function .*app_schema_check|app_schema_check.*not found|could not find the function/i.test(error.message ?? '');
}

let schemaCheckPromise: Promise<void> | null = null;

export async function checkBackendCompatibility(): Promise<void> {
  const { data, error } = await track('schema.check', () => supabase.rpc('app_schema_check'));
  if (error) {
    if (isBackendIncompatibleRpcError(error)) throw new BackendCompatibilityError();
    throw error;
  }

  const check = (data ?? {}) as SchemaCheck;
  const version = Number(check.schema_version);
  const capabilities = Array.isArray(check.capabilities)
    ? new Set(check.capabilities.filter((value): value is string => typeof value === 'string'))
    : new Set<string>();
  capacidades = capabilities;
  const missing = REQUIRED_CAPABILITIES.filter((capability) => !capabilities.has(capability));
  if (check.ok !== true || version < REQUIRED_SCHEMA_VERSION || missing.length) {
    throw new BackendCompatibilityError(
      `El backend de Supabase está desactualizado. Falta aplicar supabase/schema.sql (schema_version=${Number.isFinite(version) ? version : 'desconocida'}).`,
    );
  }
}

/* Lo que el backend ha dicho que sabe hacer, tal cual y sin filtrar.
 *
 * No es lo mismo que `REQUIRED_CAPABILITIES`: eso es lo que la app EXIGE para
 * arrancar, y esto es lo que hay ADEMÁS. Sirve para lo opcional, que hoy es una
 * sola cosa —el aviso de revelado—: contra un backend sin la migración 011 la
 * suscripción se guardaría en una tabla que no existe, así que más vale no
 * ofrecer el botón que enseñar uno que falla sin poder explicar por qué. */
let capacidades: ReadonlySet<string> = new Set();

/**
 * ¿Este backend sabe hacer esto? Para funciones que se pueden desactivar, nunca
 * para las que la app necesita: esas van en `REQUIRED_CAPABILITIES` y se
 * comprueban al arrancar.
 *
 * Un backend incompatible responde `false` en vez de propagar: quien pregunta
 * está decidiendo si pintar algo opcional, y ahí ya se está enseñando el aviso
 * de "backend desactualizado" por otro lado.
 */
export async function backendSupports(capability: string): Promise<boolean> {
  try { await ensureBackendCompatible(); } catch { return false; }
  return capacidades.has(capability);
}

async function ensureBackendCompatible(): Promise<void> {
  if (!schemaCheckPromise) {
    schemaCheckPromise = checkBackendCompatibility().catch((error) => {
      if (!(error instanceof BackendCompatibilityError)) schemaCheckPromise = null;
      throw error;
    });
  }
  return schemaCheckPromise;
}

/** Perfil de quien tiene la sesión abierta, o null si aún no tiene nombre. */
export async function loadProfile(): Promise<Identity | null> {
  const user = await currentUser();
  if (!user) return null;
  const { data, error } = await track('profiles.select', () =>
    supabase.from('profiles').select('id,name').eq('id', user.id).maybeSingle());
  if (error) throw error;
  if (data?.name) return { uid: data.id, name: data.name };
  // El nombre viajó como metadato al registrarse: la ficha se crea al primer acceso,
  // que es cuando ya existe la fila en auth.users a la que apunta profiles.id.
  const pending = typeof user.user_metadata?.name === 'string' ? user.user_metadata.name.trim() : '';
  return pending ? saveProfile(pending) : null;
}

/**
 * Quién tiene la sesión abierta, sin salir a la red.
 *
 * `getUser()` pregunta al servidor de auth en CADA llamada; `getSession()` lee
 * la sesión que ya está en el dispositivo. Para saber nuestro propio uid no
 * hace falta el viaje: quien valida el JWT de verdad es Postgres en cada
 * consulta, y las políticas comparan siempre contra `auth.uid()`, no contra lo
 * que diga el cliente.
 */
async function currentUser() {
  const { data: { session } } = await supabase.auth.getSession();
  return session?.user ?? null;
}

export async function saveProfile(name: string): Promise<Identity> {
  const user = await currentUser();
  if (!user) throw new Error('Tu sesión ha caducado. Vuelve a entrar.');
  const clean = name.trim().slice(0, 24);
  const { error } = await track('profiles.upsert', () =>
    supabase.from('profiles').upsert({ id: user.id, name: clean }));
  if (error) throw error;
  return { uid: user.id, name: clean };
}

/**
 * Firma las portadas de golpe y monta los álbumes.
 *
 * Antes se firmaba dentro de mapAlbum, una petición por carrete y en cada
 * recarga de la lista. De un carrete eliminado no se firma nada: la política
 * de almacenamiento rechazaría la petición igualmente, así que ni se pide.
 */
async function withCovers<T>(list: Row[], build: (row: Row, cover: string | null) => T): Promise<T[]> {
  const paths = list
    .filter((row) => !moment(row.deleted_at))
    .map((row) => text(row.cover_path))
    .filter(Boolean);
  const covers = paths.length ? await signedUrls(paths, COVER_TTL) : {};
  return list.map((row) => {
    const path = text(row.cover_path);
    return build(row, moment(row.deleted_at) || !path ? null : covers[path] ?? null);
  });
}

/**
 * Una página de la lista de inicio.
 *
 * Va por RPC y no por PostgREST porque lo caro no eran las columnas del
 * carrete, eran sus fotos: para escribir "12 disparos · 3/30 tuyos" el select
 * anidado devolvía una fila por foto de CADA carrete de la lista. Ahora los
 * contadores los calcula Postgres y la respuesta crece con la gente del
 * carrete, no con las fotos que tenga.
 *
 * PAGINADA desde que se vio que el tope de cien no bastaba. No era solo que
 * quien pasara de cien carretes perdiera los más antiguos sin enterarse: es que
 * Postgres recuenta las fotos de CADA carrete que devuelve, así que pedir cien
 * era pagar el historial entero de la cuenta para pintar lo que cabe en una
 * pantalla. Con veinte por página se paga lo que se mira.
 *
 * Devuelve la página tal cual, sin unirla a nada: quien llama decide si la
 * añade o si sustituye la lista, y es también quien descarta los repetidos (ver
 * el aviso sobre el desplazamiento en `albums_overview`).
 */
export async function listAlbums(offset = 0, limit = ALBUM_PAGE): Promise<Album[]> {
  await ensureBackendCompatible();
  const { data, error } = await track('albums.overview', () =>
    supabase.rpc('albums_overview', { p_limit: limit, p_offset: offset }));
  if (error) throw error;
  return withCovers((data ?? []) as Row[], mapOverview);
}

/**
 * La ficha de un carrete, SIN sus fotos.
 *
 * Antes esto bajaba el álbum entero en una consulta: ajustes, miembros y una
 * fila por CADA fotografía. Abrir un carrete de trescientas fotos —o volver a
 * entrar tras cada disparo— significaba trescientas filas para pintar una
 * pantalla en la que caben seis. Ahora los contadores los suma Postgres y las
 * fotos se piden por páginas, según se llega a ellas.
 */
export async function getAlbumMeta(id: string): Promise<Album> {
  await ensureBackendCompatible();
  const { data, error } = await track('albums.detail', () =>
    supabase.rpc('album_detail', { p_album_id: id }));
  if (error) throw error;
  const row = (Array.isArray(data) ? data[0] : data) as Row | undefined;
  if (!row) throw new Error('Ese carrete no está disponible.');
  return (await withCovers([row], mapOverview))[0];
}

/**
 * Una página de la tira, en orden de llegada.
 *
 * `offset` es el número de fotogramas ya descargados, así que la página que
 * vuelve es siempre la continuación exacta de lo que hay en pantalla y el
 * número de fotograma sale de sumar. Las fotos solo se añaden al final —el
 * orden es por hora de llegada al servidor, que no retrocede—, así que insertar
 * mientras se pagina no descoloca nada.
 */
export async function getAlbumPhotos(albumId: string, offset: number, names: Map<string, string>, limit = PHOTO_PAGE): Promise<PhotoEntry[]> {
  await ensureBackendCompatible();
  const { data, error } = await track('photos.page', () =>
    supabase.rpc('album_photos', { p_album_id: albumId, p_offset: offset, p_limit: limit }));
  if (error) throw error;
  return rows(data).map((row) => mapPhoto(row, names));
}

/** Ficha + primera página de la tira: lo que hace falta para abrir un carrete. */
export async function getAlbumById(id: string): Promise<Album> {
  const album = await getAlbumMeta(id);
  if (album.deletedAt) return album;
  const names = new Map(album.members.map((m) => [m.uid, m.name]));
  const index = await getAlbumPhotos(id, 0, names);
  return { ...album, index: sortStrip(index) };
}

export async function createAlbum(input: AlbumSettings & { cover?: Blob | null; coverExt?: string }): Promise<Album> {
  await ensureBackendCompatible();
  const { data, error } = await supabase.rpc('create_album', { p_name: input.name, p_description: input.description, p_reveal_at: new Date(input.revealAt).toISOString(), p_photo_limit: input.limit, p_film: input.film, p_allow_incomplete: input.allowIncomplete, p_require_photo_to_view: input.requirePhotoToView, p_date_stamp: input.dateStamp, p_camera: input.camera });
  if (error) throw error;
  const result = data as { album_id: string; code: string }[];
  const albumId = result[0]?.album_id;
  if (!albumId) throw new Error('No se recibió el álbum creado');
  if (input.cover) await uploadCover(albumId, input.cover, input.coverExt ?? 'jpg');
  return getAlbumById(albumId);
}

/* Los motivos por los que no se entra. `join_album` los DEVUELVE en vez de
 * lanzarlos: un `raise` en PL/pgSQL deshace la transacción entera, y con ella
 * el apunte del intento fallido que frena la fuerza bruta. El texto se escribe
 * aquí, que es donde vive el idioma de la interfaz. */
const JOIN_ERRORS: Record<string, string> = {
  not_found: 'No existe ningún carrete con ese código.',
  deleted: 'Ese carrete se ha eliminado.',
  rate_limit: 'Has probado demasiados códigos seguidos. Espera unos minutos.',
};

export async function joinAlbum(code: string): Promise<Album> {
  await ensureBackendCompatible();
  const { data, error } = await supabase.rpc('join_album', { p_code: code.trim().toUpperCase() });
  if (error) throw error;
  const result = (data ?? {}) as { ok?: boolean; album_id?: string; error?: string };
  if (!result.ok || !result.album_id) {
    throw new Error(JOIN_ERRORS[result.error ?? ''] ?? 'No se pudo entrar en ese carrete.');
  }
  return getAlbumById(result.album_id);
}

/**
 * Sube la portada con VERSIÓN en el nombre.
 *
 * Antes vivía siempre en `cover.jpg`: como el contenido podía cambiar bajo la
 * misma URL, había que cachearla una hora y revalidar, así que cada visita a
 * la lista preguntaba por la portada de cada carrete. Con el nombre versionado
 * el archivo es inmutable y se cachea un año: se baja una vez y no se vuelve a
 * pedir. La anterior se borra para no dejar basura en el bucket.
 */
export async function uploadCover(albumId: string, blob: Blob, ext: string): Promise<void> {
  const previous = await currentCoverPath(albumId);
  const path = `albums/${albumId}/cover-${Date.now()}.${ext}`;
  const { error: uploadError } = await supabase.storage.from('album-media').upload(path, blob, { contentType: blob.type || 'image/jpeg', cacheControl: '31536000, immutable', upsert: false });
  if (uploadError) throw uploadError;
  const { error } = await supabase.from('albums').update({ cover_path: path }).eq('id', albumId);
  if (error) {
    const { error: cleanupError } = await supabase.storage.from('album-media').remove([path]);
    if (cleanupError) logEvent('storage_cleanup_failed', { paso: 'cover_update', error: cleanupError.message });
    throw error;
  }
  // La vieja solo se retira cuando la nueva ya está apuntada en la fila: si se
  // borrase antes y la subida fallara, el carrete se quedaría sin portada.
  if (previous && previous !== path) {
    const { error: cleanupError } = await supabase.storage.from('album-media').remove([previous]);
    if (cleanupError) logEvent('storage_cleanup_failed', { paso: 'old_cover', error: cleanupError.message });
    forgetSigned(previous);
  }
}

async function currentCoverPath(albumId: string): Promise<string | null> {
  const { data } = await track('albums.coverPath', () =>
    supabase.from('albums').select('cover_path').eq('id', albumId).maybeSingle());
  return data?.cover_path ?? null;
}

export async function updateAlbum(albumId: string, patch: AlbumSettings, cover?: Blob | null, coverExt = 'jpg'): Promise<Album> {
  const { error } = await supabase.from('albums').update({ name: patch.name, description: patch.description, reveal_at: new Date(patch.revealAt).toISOString(), photo_limit: patch.limit, film: patch.film, allow_incomplete: patch.allowIncomplete, require_photo_to_view: patch.requirePhotoToView, date_stamp: patch.dateStamp, camera: patch.camera }).eq('id', albumId);
  if (error) throw error;
  if (cover) await uploadCover(albumId, cover, coverExt);
  return getAlbumById(albumId);
}

/* ==================================================================== *
 *  SUBIR UNA FOTOGRAFÍA
 * ==================================================================== */

export type UploadResult =
  /** La fila existe en Postgres. Puede haberla creado este intento o uno anterior. */
  | { kind: 'ok'; photo: PhotoEntry }
  /** El servidor dice que no, y decir que no es definitivo: fuera de la cola. */
  | { kind: 'rejected'; reason: string; closed: boolean }
  /** Fallo temporal (sin red, servidor caído): se vuelve a intentar más tarde. */
  | { kind: 'retry'; reason: string };

/** Storage responde así cuando el archivo YA está subido con ese nombre. */
function isDuplicateFile(error: { message?: string; statusCode?: string | number } | null): boolean {
  if (!error) return false;
  const status = String((error as { statusCode?: string | number }).statusCode ?? '');
  return status === '409' || /already exists|duplicate|resource already/i.test(error.message ?? '');
}

/** ¿El servidor ha rechazado el disparo por una regla del carrete? */
function rejectionReason(message: string): { closed: boolean } | null {
  const m = message.toLowerCase();
  if (m.includes('cerrado')) return { closed: true };
  if (m.includes('límite') || m.includes('limite')) return { closed: false };
  if (m.includes('no perteneces') || m.includes('eliminado') || m.includes('ruta de archivo')) return { closed: false };
  return null;
}

/**
 * Sube una foto de la cola. Es IDEMPOTENTE: se puede llamar tantas veces como
 * haga falta con el mismo `clientCaptureId` y el resultado será siempre la
 * misma fotografía, nunca dos.
 *
 * Los tres pasos toleran haber corrido ya:
 *   1. el archivo se sube con el id de captura por nombre, y si ya estaba
 *      (409) se sigue adelante: los bytes son los mismos;
 *   2. la miniatura, igual, y su fallo nunca tumba el disparo;
 *   3. `upload_photo()` inserta con `on conflict do nothing` y devuelve la fila
 *      que haya, la nueva o la de antes.
 *
 * ESTE ORDEN IMPORTA. Si la fila se creara primero y la subida fallara después,
 * el carrete tendría un fotograma sin archivo detrás —un hueco negro que nadie
 * puede arreglar—. Al revés, lo peor que queda es un archivo sin fila, que no
 * se le enseña a nadie y que la cola acaba convirtiendo en fila al reintentar.
 */
export async function uploadPendingPhoto(item: PendingPhoto): Promise<UploadResult> {
  const path = photoPathFor(item.albumId, item.clientCaptureId, item.ext);
  try {
    await ensureBackendCompatible();
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'No se pudo comprobar el esquema de Supabase.';
    return { kind: 'retry', reason };
  }

  const { error: uploadError } = await supabase.storage.from('album-media')
    // El nombre lleva el id de captura y el archivo no se sobrescribe nunca: es
    // inmutable, así que se cachea un año. Descargado una vez, no se vuelve a pedir.
    .upload(path, item.blob, { contentType: item.mime, cacheControl: '31536000, immutable', upsert: false });
  if (uploadError && !isDuplicateFile(uploadError as { message?: string; statusCode?: string | number })) {
    logEvent('upload_failed', { paso: 'storage', intento: item.retryCount, error: uploadError.message });
    return { kind: 'retry', reason: uploadError.message };
  }
  if (uploadError) logEvent('upload_conflict', { paso: 'storage', intento: item.retryCount });

  // La miniatura va antes de la fila pero su fallo NO cuenta como fallo del
  // disparo: sin ella la tira se cae a la foto grande, que es lo que había
  // antes de existir las miniaturas.
  if (item.thumbBlob) {
    const { error: thumbError } = await supabase.storage.from('album-media')
      .upload(thumbPathFor(path), item.thumbBlob, { contentType: item.mime, cacheControl: '31536000, immutable', upsert: false });
    if (thumbError && !isDuplicateFile(thumbError as { message?: string; statusCode?: string | number })) {
      logEvent('upload_failed', { paso: 'miniatura', error: thumbError.message });
    }
  }

  const { data, error } = await supabase.rpc('upload_photo', {
    p_album_id: item.albumId,
    p_capture_id: item.clientCaptureId,
    p_storage_path: path,
    p_film: item.film,
    p_captured_at: new Date(item.capturedAt).toISOString(),
  });

  if (error) {
    const rejected = rejectionReason(error.message ?? '');
    if (rejected) {
      // No hay reintento que arregle esto. El archivo que acabamos de subir se
      // retira para no dejarlo huérfano en el bucket.
      const { error: cleanupError } = await supabase.storage.from('album-media').remove([path, thumbPathFor(path)]);
      if (cleanupError) logEvent('storage_cleanup_failed', { paso: 'rpc_rejected', error: cleanupError.message });
      logEvent('upload_failed', { paso: 'rpc', definitivo: true, error: error.message });
      return { kind: 'rejected', reason: error.message, closed: rejected.closed };
    }
    logEvent('upload_failed', { paso: 'rpc', intento: item.retryCount, error: error.message });
    return { kind: 'retry', reason: error.message };
  }

  const row = (data ?? {}) as Row;
  if (row.duplicate === true) logEvent('upload_conflict', { paso: 'rpc', intento: item.retryCount });
  recordUpload(item.blob.size, item.thumbBlob?.size ?? 0, item.ext);

  const at = moment(row.created_at) ?? Date.now();
  return {
    kind: 'ok',
    photo: {
      id: text(row.id, item.clientCaptureId),
      uid: text(row.user_id, item.userId),
      name: text(row.user_name, 'Participante'),
      at,
      capturedAt: moment(row.captured_at) ?? item.capturedAt,
      film: item.film,
      storagePath: path,
      captureId: item.clientCaptureId,
    },
  };
}

/* ==================================================================== *
 *  BORRADO
 * ==================================================================== */

/** Storage no acepta borrados ilimitados por petición: se va por tandas. */
const REMOVE_BATCH = 100;
/** Cuántas rutas se piden de golpe al recoger los archivos de un carrete. */
const PATH_PAGE = 500;
/** Cuántos objetos se piden de golpe al listar una carpeta del bucket. */
const LIST_PAGE = 1000;

/**
 * TODAS las rutas de archivo de un carrete, sin traerse las fotos enteras.
 *
 * Hace falta porque la tira que hay en memoria es solo la primera página: con
 * la lista de pantalla se habrían borrado las cuarenta primeras fotos y las
 * demás se habrían quedado ocupando el bucket para siempre, sin ninguna fila
 * que dijera ya qué archivos eran.
 */
export async function albumStoragePaths(albumId: string): Promise<string[]> {
  const primera = await rutasPorRpc(albumId, 0);
  // `null` significa que este backend todavía no tiene `album_storage_paths`,
  // o sea que tampoco tiene cerrada la tabla: leerla directamente funciona.
  if (primera === null) return rutasPorTabla(albumId);

  const paths: string[] = [];
  acumular(primera, paths);
  if (primera.length < PATH_PAGE) return paths;

  for (let offset = PATH_PAGE; ; offset += PATH_PAGE) {
    const page = await rutasPorRpc(albumId, offset);
    // A media paginación la función no puede desaparecer: si contesta que no
    // está, es que pasa algo raro y es mejor fallar que borrar a medias.
    if (page === null) throw new Error('album_storage_paths dejó de responder a mitad del borrado');
    acumular(page, paths);
    if (page.length < PATH_PAGE) return paths;
  }
}

/** Añade la foto y la miniatura que cuelga de ella. */
function acumular(rutas: string[], destino: string[]): void {
  for (const ruta of rutas) {
    if (!ruta) continue;
    destino.push(ruta, thumbPathFor(ruta));
  }
}

/**
 * Una página de rutas por la vía buena: la función `security definer` que
 * responde solo a quien creó el carrete.
 *
 * Devuelve `null` —y solo eso significa "aquí no está"— cuando el backend
 * todavía no tiene la migración 010. Cualquier otro error se propaga: si la
 * llamada falla por red o por permisos y nos calláramos, `deleteAlbum` creería
 * que el carrete no tiene archivos y dejaría el bucket lleno de fotos que ya
 * nadie puede localizar.
 */
async function rutasPorRpc(albumId: string, offset: number): Promise<string[] | null> {
  const { data, error } = await supabase.rpc('album_storage_paths', {
    p_album_id: albumId, p_offset: offset, p_limit: PATH_PAGE,
  });
  if (error) {
    if (error.code === 'PGRST202') return null;
    throw error;
  }
  return (data ?? []) as string[];
}

/**
 * La vía de antes de la migración 010, que se conserva a propósito.
 *
 * Con la 010 aplicada esto no sirve para un carrete sin revelar —la política de
 * `photos` ya no devuelve filas—, y por eso existe la función de arriba. Pero
 * mientras el backend no la tenga, esta es la única forma de recoger las rutas,
 * y sin ella el cliente nuevo no podría borrar carretes contra un backend
 * viejo. Es lo que permite desplegar la app y aplicar la migración en el orden
 * que convenga, en vez de tener que hacer las dos cosas en el mismo instante.
 */
async function rutasPorTabla(albumId: string): Promise<string[]> {
  const paths: string[] = [];
  for (let offset = 0; ; offset += PATH_PAGE) {
    const { data, error } = await supabase
      .from('photos').select('storage_path')
      .eq('album_id', albumId)
      .order('created_at', { ascending: true })
      .range(offset, offset + PATH_PAGE - 1);
    if (error) throw error;
    const page = (data ?? []) as { storage_path: string }[];
    for (const { storage_path } of page) {
      if (!storage_path) continue;
      paths.push(storage_path, thumbPathFor(storage_path));
    }
    if (page.length < PATH_PAGE) break;
  }
  return paths;
}

/**
 * Archivos del bucket que ya no tienen fila en `photos`.
 *
 * Solo pueden aparecer si la app murió entre subir el archivo y crear la fila y
 * además se perdió la cola local. Se recogen al eliminar el carrete, que es
 * cuando se puede saber con seguridad que sobran. Es un mejor esfuerzo: listar
 * pasa por la política de lectura del bucket, así que en un carrete sin revelar
 * puede devolver poco o nada. Los que se escapen no se le enseñan a nadie.
 */
async function orphanFiles(albumId: string, known: Set<string>): Promise<string[]> {
  const found: string[] = [];
  for (const carpeta of [`albums/${albumId}/photos`, `albums/${albumId}`]) {
    try {
      // Por páginas, como `albumStoragePaths`. Antes se pedía una sola tanda de
      // mil: un carrete que pasara de mil archivos —cinco personas disparando a
      // tope, contando que cada foto son dos ficheros con su miniatura— dejaba
      // el resto en el bucket al eliminarlo, y sin fila en `photos` que dijera
      // qué eran ya no había forma de encontrarlos nunca más. Ocupaban y se
      // pagaban para siempre.
      const vistos = new Set<string>();
      for (let offset = 0; ; offset += LIST_PAGE) {
        const { data, error } = await supabase.storage.from('album-media')
          .list(carpeta, { limit: LIST_PAGE, offset, sortBy: { column: 'name', order: 'asc' } });
        if (error || !data?.length) break;

        let nuevos = 0;
        for (const file of data) {
          // Las entradas de carpeta vienen sin metadatos: no son archivos.
          if (!file.name || !file.id) continue;
          const full = `${carpeta}/${file.name}`;
          if (vistos.has(full)) continue;
          vistos.add(full);
          nuevos++;
          if (!known.has(full)) found.push(full);
        }

        // La página incompleta es el final normal. Lo de `nuevos` es el seguro
        // de parada: si alguna versión de Storage ignorase el desplazamiento,
        // la misma tanda llena volvería en bucle para siempre, y aquí se corta
        // en cuanto una página no aporta ningún nombre que no se hubiera visto.
        if (data.length < LIST_PAGE || nuevos === 0) break;
      }
    } catch { /* sin permiso para listar: se sigue con lo que dice la base */ }
  }
  return found;
}

/**
 * Elimina el carrete de verdad.
 *
 * Primero se van los ARCHIVOS —fotos, miniaturas y portada—, porque son lo que
 * ocupa y lo que se paga, y porque Storage no se puede vaciar desde SQL: borrar
 * la fila de `photos` no retira el archivo, y sin fila ya nadie sabría qué
 * archivo había que retirar. Solo cuando el bucket está limpio se llama a la
 * base, que borra las filas de las fotos y deja el carrete marcado para que
 * quien estaba dentro se encuentre el aviso en vez de un hueco sin explicación.
 *
 * Si la limpieza del bucket falla, no se toca la base: las filas siguen ahí y
 * el borrado se puede reintentar sin dejar archivos que nadie pueda localizar.
 */
export async function deleteAlbum(album: Album): Promise<void> {
  const files = await albumStoragePaths(album.id);
  if (album.coverPath) files.push(album.coverPath);
  files.push(...await orphanFiles(album.id, new Set(files)));

  for (let i = 0; i < files.length; i += REMOVE_BATCH) {
    const { error } = await supabase.storage.from('album-media').remove(files.slice(i, i + REMOVE_BATCH));
    // Las miniaturas que nunca existieron no dan error: `remove` ignora lo que
    // no encuentra. Un error aquí es de permisos o de red, y sí importa.
    if (error) throw new Error(`No se pudieron borrar los archivos del carrete: ${error.message}`);
  }

  const { error } = await supabase.rpc('delete_album', { p_album_id: album.id });
  if (error) throw error;
  // Las firmas guardadas seguirían abriendo los archivos de un carrete que ya
  // no se puede ver: se tiran en el momento, junto con los bytes cacheados.
  forgetSigned(`albums/${album.id}/`);
}

/** Quita de tu lista un carrete ya eliminado. Si eras la última persona, la ficha se borra del todo. */
export async function forgetAlbum(albumId: string): Promise<void> {
  const { error } = await supabase.rpc('forget_album', { p_album_id: albumId });
  if (error) throw error;
  forgetSigned(`albums/${albumId}/`);
}

/**
 * Borra las lápidas de los carretes eliminados hace tiempo.
 *
 * El aviso de "carrete eliminado" ya ha cumplido pasado el plazo, así que la
 * fila desaparece de verdad. Se llama una vez por sesión y su resultado no le
 * importa a nadie: si falla, se reintenta en la siguiente.
 */
export async function purgeDeletedAlbums(): Promise<void> {
  const { error } = await supabase.rpc('purge_my_deleted_albums');
  if (error) console.warn('No se pudieron limpiar los carretes eliminados:', error.message);
}

export async function revealAlbum(albumId: string): Promise<Album> {
  const { error } = await supabase.rpc('reveal_album', { p_album_id: albumId });
  if (error) throw error;
  return getAlbumById(albumId);
}

/* ==================================================================== *
 *  FIRMAS
 * ==================================================================== */

export async function photoUrl(path: string): Promise<string | null> { return signedUrl(path, PHOTO_TTL); }

/** La firma de una portada. Se pide suelta cuando Realtime avisa de que ha cambiado. */
export async function coverUrl(path: string): Promise<string | null> { return signedUrl(path, COVER_TTL); }

/**
 * Una firma nueva de verdad, tirando la guardada.
 *
 * Solo para reintentar una descarga que ha fallado: si el fallo viene de la
 * firma, devolver la misma que acaba de fallar no arreglaría nada.
 */
export async function renewPhotoUrl(path: string): Promise<string | null> {
  forgetSigned(path);
  return signedUrl(path, PHOTO_TTL);
}

/** Las firmas de un puñado de rutas en una sola petición: ruta → URL. */
export async function photoUrlsFor(paths: string[]): Promise<Record<string, string>> {
  if (!paths.length) return {};
  return track('storage.signPhotos', () => signedUrls(paths, PHOTO_TTL));
}

/** El nombre de una persona del carrete, para cuando Realtime avisa de que ha
 *  entrado alguien nuevo. Una fila, en vez de recargar la ficha entera. */
export async function memberName(userId: string): Promise<string> {
  const { data } = await track('profiles.one', () =>
    supabase.from('profiles').select('name').eq('id', userId).maybeSingle());
  return data?.name ?? 'Participante';
}
