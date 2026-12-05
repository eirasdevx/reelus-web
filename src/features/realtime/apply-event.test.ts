/* Lo que se comprueba aquí es que un aviso de Realtime NO duplique una
 * fotografía y NO descuadre los contadores: las dos cosas que se veían de
 * verdad en pantalla cuando varias personas disparaban a la vez. */

import test from 'node:test';
import assert from 'node:assert/strict';
import { applyAlbumEvents, withMemberName } from './apply-event.ts';
import type { Album } from '@/types/domain';
import type { AlbumEvent } from './subscribe';

const T0 = Date.parse('2026-06-01T20:00:00Z');

function foto(id: string, uid: string, at: number, captureId = id) {
  return {
    id, uid, name: uid === 'u1' ? 'Marta' : 'Leo', at, capturedAt: at,
    film: 'bn', storagePath: `albums/a1/photos/${id}.webp`, captureId,
  };
}

function album(patch: Partial<Album> = {}): Album {
  return {
    id: 'a1', code: 'ABC234', name: 'Cádiz', description: '',
    revealAt: T0 + 86_400_000, limit: 30, film: 'libre',
    allowIncomplete: true, requirePhotoToView: false, dateStamp: 'clasico', camera: 'libre',
    ownerUid: 'u1', ownerName: 'Marta', createdAt: T0, deletedAt: null,
    cover: null, coverPath: null,
    members: [{ uid: 'u1', name: 'Marta', at: T0 }, { uid: 'u2', name: 'Leo', at: T0 }],
    counts: { u1: 1, u2: 0 }, total: 1,
    index: [foto('p1', 'u1', T0)],
    ...patch,
  };
}

const filaFoto = (id: string, uid: string, captureId = id) => ({
  id, album_id: 'a1', user_id: uid, storage_path: `albums/a1/photos/${id}.webp`,
  film: 'bn', created_at: '2026-06-01T20:05:00Z', captured_at: '2026-06-01T20:04:00Z',
  client_capture_id: captureId,
});

const evento = (e: Partial<AlbumEvent>): AlbumEvent =>
  ({ table: 'photos', eventType: 'INSERT', row: null, old: null, ...e });

/* --------------------------- fotos nuevas --------------------------- */

test('una foto de otra persona entra en la tira y sube su contador', () => {
  const r = applyAlbumEvents(album(), [evento({ row: filaFoto('p2', 'u2') })]);
  assert.equal(r.reload, false, 'no debe hacer falta recargar la ficha entera');
  assert.equal(r.changed, true);
  assert.equal(r.album.total, 2);
  assert.deepEqual(r.album.counts, { u1: 1, u2: 1 });
  assert.deepEqual(r.album.index.map((p) => p.id), ['p1', 'p2']);
});

test('el eco del disparo propio no duplica la fotografía', () => {
  // Ya está en pantalla desde antes de que el aviso diera la vuelta.
  const r = applyAlbumEvents(album(), [evento({ row: filaFoto('p1', 'u1') })]);
  assert.equal(r.changed, false);
  assert.equal(r.album.total, 1);
  assert.deepEqual(r.album.counts, { u1: 1, u2: 0 });
});

test('el eco se reconoce por el id de captura aunque el id no coincida', () => {
  const conCaptura = album({ index: [foto('temporal', 'u1', T0, 'cap-1')] });
  const r = applyAlbumEvents(conCaptura, [evento({ row: filaFoto('p9', 'u1', 'cap-1') })]);
  assert.equal(r.changed, false, 'misma captura, misma fotografía');
  assert.equal(r.album.index.length, 1);
});

test('el mismo aviso repetido dos veces solo cuenta una', () => {
  const fila = filaFoto('p2', 'u2');
  const r = applyAlbumEvents(album(), [evento({ row: fila }), evento({ row: fila })]);
  assert.equal(r.album.total, 2);
  assert.equal(r.album.index.length, 2);
});

test('con la tira paginada, la foto cuenta pero no se cuela en el hueco 41', () => {
  // Cargada la primera página de un carrete de 300: meterla aquí le pondría un
  // número de fotograma que no le corresponde.
  const parcial = album({ total: 300, index: [foto('p1', 'u1', T0)] });
  const r = applyAlbumEvents(parcial, [evento({ row: filaFoto('p2', 'u2') })]);
  assert.equal(r.album.total, 301);
  assert.deepEqual(r.album.counts, { u1: 1, u2: 1 });
  assert.equal(r.album.index.length, 1, 'la tira no crece hasta que se pida esa página');
});

/* ------------------------ borrado y edición ------------------------- */

test('un borrado quita la foto y baja los contadores', () => {
  const dos = album({ index: [foto('p1', 'u1', T0), foto('p2', 'u2', T0 + 1)], counts: { u1: 1, u2: 1 }, total: 2 });
  const r = applyAlbumEvents(dos, [evento({ eventType: 'DELETE', old: { id: 'p2' } })]);
  assert.deepEqual(r.album.index.map((p) => p.id), ['p1']);
  assert.equal(r.album.total, 1);
  assert.deepEqual(r.album.counts, { u1: 1, u2: 0 });
});

test('editar la ficha se aplica sin volver a bajarla', () => {
  const r = applyAlbumEvents(album(), [evento({
    table: 'albums', eventType: 'UPDATE',
    row: { id: 'a1', name: 'Cádiz 2026', photo_limit: 12, allow_incomplete: false, reveal_at: '2026-07-01T18:00:00Z' },
  })]);
  assert.equal(r.reload, false);
  assert.equal(r.album.name, 'Cádiz 2026');
  assert.equal(r.album.limit, 12);
  assert.equal(r.album.allowIncomplete, false);
  assert.equal(r.album.revealAt, Date.parse('2026-07-01T18:00:00Z'));
});

test('eliminar el carrete llega como una marca de tiempo en la ficha', () => {
  const r = applyAlbumEvents(album(), [evento({
    table: 'albums', eventType: 'UPDATE',
    row: { id: 'a1', deleted_at: '2026-06-02T10:00:00Z' },
  })]);
  assert.equal(r.album.deletedAt, Date.parse('2026-06-02T10:00:00Z'));
});

test('una portada nueva se marca como pendiente de firmar', () => {
  const conPortada = album({ coverPath: 'albums/a1/cover-1.webp', cover: 'https://vieja' });
  const r = applyAlbumEvents(conPortada, [evento({
    table: 'albums', eventType: 'UPDATE',
    row: { id: 'a1', cover_path: 'albums/a1/cover-2.webp' },
  })]);
  assert.equal(r.album.coverPath, 'albums/a1/cover-2.webp');
  assert.equal(r.album.cover, null, 'la firma vieja no vale para el archivo nuevo');
});

/* ------------------------------ gente ------------------------------- */

test('quien entra aparece al momento, y su nombre se pide aparte', () => {
  const r = applyAlbumEvents(album(), [evento({
    table: 'album_members', eventType: 'INSERT',
    row: { album_id: 'a1', user_id: 'u3', joined_at: '2026-06-01T21:00:00Z' },
  })]);
  assert.deepEqual(r.unknownMembers, ['u3']);
  assert.equal(r.album.members.length, 3);
  assert.equal(r.album.counts?.u3, 0, 'empieza a cero: cuenta como que falta por disparar');

  const conNombre = withMemberName(r.album, 'u3', 'Ana');
  assert.equal(conNombre.members.find((m) => m.uid === 'u3')?.name, 'Ana');
});

test('quien ya está no se añade dos veces', () => {
  const r = applyAlbumEvents(album(), [evento({
    table: 'album_members', eventType: 'INSERT',
    row: { album_id: 'a1', user_id: 'u2', joined_at: '2026-06-01T21:00:00Z' },
  })]);
  assert.equal(r.album.members.length, 2);
  assert.deepEqual(r.unknownMembers, []);
});

test('quien se va desaparece de la lista', () => {
  const r = applyAlbumEvents(album(), [evento({
    table: 'album_members', eventType: 'DELETE', old: { album_id: 'a1', user_id: 'u2' },
  })]);
  assert.deepEqual(r.album.members.map((m) => m.uid), ['u1']);
});

/* ------------------------- lo que no se sabe ------------------------ */

test('un aviso que no se sabe aplicar pide recargar, y solo entonces', () => {
  const r = applyAlbumEvents(album(), [evento({ eventType: 'TRUNCATE' })]);
  assert.equal(r.reload, true);
});

test('una ráfaga de diez disparos se resuelve en una sola pasada', () => {
  const eventos = Array.from({ length: 10 }, (_, i) => evento({ row: filaFoto(`n${i}`, 'u2') }));
  const r = applyAlbumEvents(album(), eventos);
  assert.equal(r.reload, false);
  assert.equal(r.album.total, 11);
  assert.equal(r.album.counts?.u2, 10);
});
