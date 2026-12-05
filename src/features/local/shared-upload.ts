/* ------------------------------------------------------------------ *
 *  DE LA GALERÍA A UN CARRETE COMPARTIDO
 *
 *  Siempre por decisión explícita, foto a foto o en lote desde el selector
 *  (como `PhotoDetailViewModel.ShareToAlbum` y `PhotoPickerViewModel` en la
 *  app). La foto entra por la MISMA cola que un disparo del visor: primero se
 *  guarda en la cola del dispositivo y luego se sube, así que sin cobertura
 *  tampoco se pierde. Va la versión revelada, sin metadatos (salió de un
 *  canvas); el original sin revelar, si se guardó, no sale nunca de aquí.
 * ------------------------------------------------------------------ */

import type { PendingPhoto } from '@/features/photos/photo-queue';
import { getFile, getPhoto } from './local-library';
import { deriveCaptureId } from './local-rules';

/** Un carrete compartido al que todavía se puede subir. */
export type SharedTarget = { id: string; name: string; code: string; left: number };

/** Qué ha pasado con una subida desde la galería. */
export type UploadSummary = { subidas: number; enCola: number; fallidas: number; motivo: string | null };

/** La entrada de la cola para una foto local. `null` si la foto ya no existe. */
export async function pendingFromLocal(photoId: string, albumId: string, userId: string): Promise<PendingPhoto | null> {
  const photo = await getPhoto(photoId);
  if (!photo) return null;
  const [blob, thumb] = await Promise.all([getFile(photoId, 'foto'), getFile(photoId, 'mini')]);
  if (!blob) return null;
  return {
    clientCaptureId: await deriveCaptureId(photo.id, albumId),
    albumId,
    userId,
    capturedAt: photo.createdAt,
    film: photo.filmId,
    ext: photo.ext,
    mime: photo.mime,
    blob,
    // Si no hay miniatura propia, `getFile` devuelve la foto grande: no se sube dos veces.
    thumbBlob: thumb && thumb !== blob ? thumb : null,
    status: 'pending',
    retryCount: 0,
    createdAt: Date.now(),
    nextAttemptAt: 0,
    lastError: null,
  };
}

export function describeUpload(s: UploadSummary): string {
  const partes: string[] = [];
  if (s.subidas) partes.push(s.subidas === 1 ? '1 foto subida al carrete' : `${s.subidas} fotos subidas al carrete`);
  if (s.enCola) partes.push(s.enCola === 1 ? '1 se subirá al volver la conexión' : `${s.enCola} se subirán al volver la conexión`);
  if (s.fallidas) partes.push(`${s.fallidas} no ${s.fallidas === 1 ? 'ha entrado' : 'han entrado'}${s.motivo ? ` (${s.motivo})` : ''}`);
  if (!partes.length) return 'No se ha subido nada.';
  return `${partes.join('. ')}. Tus fotos locales siguen intactas.`;
}
