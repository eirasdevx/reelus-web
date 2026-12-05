/* ------------------- avisos de Realtime, uno a uno -------------------- *
 *  Función PURA: entra el carrete que hay en memoria y la ráfaga de avisos, y
 *  sale el carrete ya corregido. Sin red, sin React y sin efectos, así que se
 *  puede comprobar con filas de mentira.
 *
 *  LA REGLA: un aviso NO provoca una consulta. Antes, cualquier cambio que no
 *  fuese una foto nueva volvía a bajar la ficha completa del carrete —en un
 *  álbum de diez personas, cada disparo de cualquiera hacía que los otros nueve
 *  dispositivos se descargasen las trescientas filas otra vez—. El aviso ya
 *  trae la fila entera: se aplica y punto.
 *
 *  El único caso que todavía necesita una consulta es alguien entrando en el
 *  carrete: la fila de `album_members` no lleva el NOMBRE. Se pide ese nombre
 *  suelto (una fila), no la ficha entera. Y el `reload` completo queda para lo
 *  que no se sabe interpretar, que no debería ocurrir nunca.
 * --------------------------------------------------------------------- */

import type { Album, Member, PhotoEntry } from '@/types/domain';
import type { AlbumEvent } from './subscribe';
/* Ruta relativa y con extensión, a diferencia del resto del proyecto: este
 * módulo es puro y se ejercita con `node --test`, que no entiende el alias
 * `@/` del bundler. Los imports de arriba son de TIPO y desaparecen al
 * compilar, así que esos sí pueden usarlo. */
import { camera, mapPhoto, moment, sortStrip, text } from '../../services/supabase/mappers.ts';

export type ApplyResult = {
  album: Album;
  /** Cambió algo que hay que repintar. */
  changed: boolean;
  /** Personas nuevas de las que hace falta pedir el nombre. */
  unknownMembers: string[];
  /** Ha llegado algo que no se sabe aplicar: toca recargar la ficha. */
  reload: boolean;
};

/** ¿La tira que hay en memoria es el carrete ENTERO o solo su primera página? */
function fullyLoaded(album: Album): boolean {
  return album.index.length >= album.total;
}

function bumpCount(counts: Record<string, number> | null, uid: string, delta: number): Record<string, number> | null {
  if (!counts || !uid) return counts;
  return { ...counts, [uid]: Math.max(0, (counts[uid] || 0) + delta) };
}

function applyPhotoInsert(album: Album, row: Record<string, unknown>): { album: Album; changed: boolean } {
  const id = text(row.id);
  const captureId = text(row.client_capture_id) || id;
  if (!id) return { album, changed: false };

  // El eco de un disparo propio, o un aviso repetido: ya está en pantalla desde
  // antes de que diera la vuelta por el servidor. Se mira también por id de
  // captura, que es lo que comparten la copia optimista y la fila real.
  if (album.index.some((p) => p.id === id || p.captureId === captureId)) return { album, changed: false };

  const names = new Map(album.members.map((m) => [m.uid, m.name]));
  const entry = mapPhoto(row, names);
  const wasComplete = fullyLoaded(album);

  return {
    album: {
      ...album,
      // Solo se mete en la tira si la tira estaba entera. Con un carrete
      // paginado, colar la foto en el hueco 41 le pondría un número de
      // fotograma que no le corresponde: se cuenta y ya se descargará al pasar
      // de página.
      index: wasComplete ? sortStrip([...album.index, entry]) : album.index,
      counts: bumpCount(album.counts, entry.uid, 1),
      total: (album.total ?? 0) + 1,
    },
    changed: true,
  };
}

function applyPhotoDelete(album: Album, old: Record<string, unknown>): { album: Album; changed: boolean } {
  const id = text(old.id);
  if (!id) return { album, changed: false };
  const gone = album.index.find((p) => p.id === id);
  if (!gone && !album.total) return { album, changed: false };
  return {
    album: {
      ...album,
      index: album.index.filter((p) => p.id !== id),
      counts: gone ? bumpCount(album.counts, gone.uid, -1) : album.counts,
      total: Math.max(0, (album.total ?? 0) - 1),
    },
    changed: true,
  };
}

function applyPhotoUpdate(album: Album, row: Record<string, unknown>): { album: Album; changed: boolean } {
  const id = text(row.id);
  if (!id || !album.index.some((p) => p.id === id)) return { album, changed: false };
  const names = new Map(album.members.map((m) => [m.uid, m.name]));
  const fresh = mapPhoto(row, names);
  return {
    album: { ...album, index: album.index.map((p) => (p.id === id ? { ...p, ...fresh } : p)) },
    changed: true,
  };
}

/** Solo las columnas del álbum que la pantalla pinta. El resto no se toca. */
function applyAlbumUpdate(album: Album, row: Record<string, unknown>): { album: Album; changed: boolean } {
  const next: Album = {
    ...album,
    name: text(row.name, album.name),
    description: text(row.description, album.description),
    revealAt: moment(row.reveal_at) ?? album.revealAt,
    limit: Number(row.photo_limit ?? album.limit),
    film: text(row.film, album.film),
    allowIncomplete: row.allow_incomplete === undefined ? album.allowIncomplete : row.allow_incomplete !== false,
    requirePhotoToView: row.require_photo_to_view === undefined ? album.requirePhotoToView : row.require_photo_to_view === true,
    dateStamp: text(row.date_stamp, album.dateStamp),
    camera: row.camera === undefined ? album.camera : camera(row.camera),
    deletedAt: moment(row.deleted_at),
    coverPath: text(row.cover_path) || album.coverPath,
  };
  /* La portada nueva necesita una firma que aquí no se puede pedir: se marca
   * como pendiente poniéndola a null y quien llama la firmará si hace falta. */
  const coverChanged = next.coverPath !== album.coverPath;
  return { album: coverChanged ? { ...next, cover: null } : next, changed: true };
}

export function applyAlbumEvents(album: Album, events: AlbumEvent[]): ApplyResult {
  let next = album;
  let changed = false;
  let reload = false;
  const unknownMembers: string[] = [];

  for (const e of events) {
    if (e.table === 'photos') {
      if (e.eventType === 'INSERT' && e.row) {
        const out = applyPhotoInsert(next, e.row); next = out.album; changed ||= out.changed;
      } else if (e.eventType === 'DELETE' && e.old) {
        const out = applyPhotoDelete(next, e.old); next = out.album; changed ||= out.changed;
      } else if (e.eventType === 'UPDATE' && e.row) {
        const out = applyPhotoUpdate(next, e.row); next = out.album; changed ||= out.changed;
      } else {
        reload = true;
      }
      continue;
    }

    if (e.table === 'albums') {
      if (e.eventType === 'UPDATE' && e.row) {
        const out = applyAlbumUpdate(next, e.row); next = out.album; changed ||= out.changed;
      } else if (e.eventType === 'DELETE') {
        // La ficha ha desaparecido del todo: aquí ya no hay carrete que pintar.
        reload = true;
      } else {
        reload = true;
      }
      continue;
    }

    if (e.table === 'album_members') {
      if (e.eventType === 'INSERT' && e.row) {
        const uid = text(e.row.user_id);
        if (uid && !next.members.some((m) => m.uid === uid)) {
          const member: Member = { uid, name: 'Participante', at: moment(e.row.joined_at) ?? Date.now() };
          next = {
            ...next,
            members: [...next.members, member],
            // Quien acaba de entrar no ha disparado: su contador empieza a cero
            // y así aparece de inmediato en la lista de "falta que dispare".
            counts: next.counts ? { ...next.counts, [uid]: next.counts[uid] ?? 0 } : next.counts,
          };
          unknownMembers.push(uid);
          changed = true;
        }
      } else if (e.eventType === 'DELETE' && e.old) {
        const uid = text(e.old.user_id);
        if (uid && next.members.some((m) => m.uid === uid)) {
          next = { ...next, members: next.members.filter((m) => m.uid !== uid) };
          changed = true;
        }
      } else {
        reload = true;
      }
    }
  }

  return { album: next, changed, unknownMembers, reload };
}

/** Pone el nombre real de alguien que acababa de entrar, en la ficha y en sus fotos. */
export function withMemberName(album: Album, uid: string, name: string): Album {
  return {
    ...album,
    members: album.members.map((m) => (m.uid === uid ? { ...m, name } : m)),
    index: album.index.map((p: PhotoEntry) => (p.uid === uid ? { ...p, name } : p)),
  };
}
