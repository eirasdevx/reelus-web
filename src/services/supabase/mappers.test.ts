import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mapOverview, mapPhoto, mergeAlbums, mergeStrip, moment, photoPathFor, sortStrip, thumbPathFor,
} from './mappers.ts';
import type { Album, PhotoEntry } from '@/types/domain';

/* ---------------------------- mapOverview --------------------------- */

const FILA = {
  id: 'a1', code: 'ABC234', name: 'Cádiz', description: 'tres días',
  owner_id: 'u1', owner_name: 'Marta',
  reveal_at: '2026-07-01T18:00:00Z', photo_limit: 24, film: 'cromo',
  allow_incomplete: false, require_photo_to_view: true,
  date_stamp: 'barras', camera: 'libre', cover_path: 'albums/a1/cover-1.webp',
  created_at: '2026-06-01T10:00:00Z', deleted_at: null,
  members: [{ uid: 'u1', name: 'Marta', at: '2026-06-01T10:00:00Z' }],
  photo_counts: { u1: 7 },
  photo_total: 7,
};

test('mapOverview traslada la ficha entera sin inventarse nada', () => {
  const album = mapOverview(FILA, 'https://firma');
  assert.equal(album.id, 'a1');
  assert.equal(album.code, 'ABC234');
  assert.equal(album.limit, 24);
  assert.equal(album.film, 'cromo');
  assert.equal(album.allowIncomplete, false);
  assert.equal(album.requirePhotoToView, true);
  assert.equal(album.camera, 'libre');
  assert.equal(album.ownerName, 'Marta');
  assert.equal(album.cover, 'https://firma');
  assert.equal(album.coverPath, 'albums/a1/cover-1.webp');
  assert.equal(album.revealAt, Date.parse('2026-07-01T18:00:00Z'));
  assert.equal(album.deletedAt, null);
  assert.deepEqual(album.counts, { u1: 7 });
  assert.equal(album.total, 7);
  assert.deepEqual(album.index, [], 'la ficha nunca trae fotos: van paginadas');
  assert.equal(album.members[0].name, 'Marta');
});

test('mapOverview aguanta una fila incompleta con valores por defecto', () => {
  const album = mapOverview({ id: 'a2' }, null);
  assert.equal(album.limit, 30);
  assert.equal(album.film, 'libre');
  assert.equal(album.allowIncomplete, true);
  assert.equal(album.requirePhotoToView, false);
  assert.equal(album.dateStamp, 'clasico');
  assert.equal(album.camera, 'trasera', 'los carretes anteriores a la migración 004');
  assert.equal(album.total, 0);
  assert.deepEqual(album.counts, {});
  assert.deepEqual(album.members, []);
});

test('un carrete eliminado conserva su marca de tiempo', () => {
  const album = mapOverview({ ...FILA, deleted_at: '2026-06-20T09:00:00Z' }, null);
  assert.equal(album.deletedAt, Date.parse('2026-06-20T09:00:00Z'));
  assert.equal(album.cover, null);
});

test('moment devuelve null en vez de NaN con una fecha vacía', () => {
  assert.equal(moment(null), null);
  assert.equal(moment(''), null);
  assert.equal(moment('no es una fecha'), null);
  assert.equal(moment('2026-01-01T00:00:00Z'), Date.parse('2026-01-01T00:00:00Z'));
});

/* ------------------------------- rutas ------------------------------ */

test('la miniatura conserva la extensión de su foto', () => {
  assert.equal(thumbPathFor('albums/a1/photos/p1.webp'), 'albums/a1/photos/p1-thumb.webp');
  assert.equal(thumbPathFor('albums/a1/photos/p1.jpg'), 'albums/a1/photos/p1-thumb.jpg');
  assert.equal(thumbPathFor('albums/a1/photos/p1.JPEG'), 'albums/a1/photos/p1-thumb.JPEG');
});

test('una ruta sin extensión conocida se deja como está', () => {
  assert.equal(thumbPathFor('albums/a1/photos/p1'), 'albums/a1/photos/p1');
});

test('photoPathFor arma la ruta que valida upload_photo en Postgres', () => {
  assert.equal(photoPathFor('a1', 'c9', 'webp'), 'albums/a1/photos/c9.webp');
  assert.equal(photoPathFor('a1', 'c9', 'jpg'), 'albums/a1/photos/c9.jpg');
});

/* ----------------------------- mapPhoto ----------------------------- */

const NOMBRES = new Map([['u1', 'Marta']]);

test('mapPhoto separa cuándo se disparó de cuándo llegó', () => {
  const p = mapPhoto({
    id: 'p1', user_id: 'u1', storage_path: 'albums/a1/photos/p1.webp', film: 'bn',
    created_at: '2026-06-02T00:03:00Z', captured_at: '2026-06-01T23:59:00Z',
    client_capture_id: 'cap-1',
  }, NOMBRES);
  assert.equal(p.at, Date.parse('2026-06-02T00:03:00Z'), 'la tira ordena por la hora del servidor');
  assert.equal(p.capturedAt, Date.parse('2026-06-01T23:59:00Z'), 'la fecha grabada es la del disparo');
  assert.equal(p.captureId, 'cap-1');
  assert.equal(p.name, 'Marta');
});

test('una foto anterior a las columnas nuevas se apaña con lo que hay', () => {
  const p = mapPhoto({
    id: 'p0', user_id: 'u1', storage_path: 'albums/a1/photos/p0.jpg', film: 'desechable',
    created_at: '2026-01-01T00:00:00Z',
  }, NOMBRES);
  assert.equal(p.capturedAt, p.at, 'sin captured_at, la hora de llegada');
  assert.equal(p.captureId, 'p0', 'el id de la foto ERA el identificador de captura');
});

test('el autor que no está en la lista de miembros no rompe la tira', () => {
  const p = mapPhoto({ id: 'p2', user_id: 'fantasma', created_at: '2026-06-02T00:00:00Z' }, NOMBRES);
  assert.equal(p.name, 'Participante');
});

/* -------------------------- paginación ------------------------------ */

function foto(id: string, at: number, captureId = id): PhotoEntry {
  return { id, uid: 'u1', name: 'Marta', at, capturedAt: at, film: 'bn', storagePath: `albums/a1/photos/${id}.webp`, captureId };
}

test('mergeStrip encadena páginas en orden', () => {
  const pagina1 = [foto('p1', 1), foto('p2', 2)];
  const pagina2 = [foto('p3', 3), foto('p4', 4)];
  assert.deepEqual(mergeStrip(pagina1, pagina2).map((p) => p.id), ['p1', 'p2', 'p3', 'p4']);
});

test('pedir dos veces la misma página no duplica fotogramas', () => {
  const pagina = [foto('p1', 1), foto('p2', 2)];
  const una = mergeStrip([], pagina);
  const otra = mergeStrip(una, pagina);
  assert.deepEqual(otra.map((p) => p.id), ['p1', 'p2']);
});

test('la copia optimista de un disparo propio no se duplica al llegar la página', () => {
  // Al subir, la foto se pinta con el id que le dio el servidor; si una página
  // posterior la trae otra vez, se reconoce por su identificador de captura.
  const optimista = [foto('p9', 9, 'cap-9')];
  const delServidor = [{ ...foto('otro-id', 9, 'cap-9') }];
  assert.equal(mergeStrip(optimista, delServidor).length, 1);
});

test('la tira se ordena por hora de llegada, y el id desempata', () => {
  const desordenadas = [foto('b', 5), foto('a', 5), foto('c', 1)];
  assert.deepEqual(sortStrip(desordenadas).map((p) => p.id), ['c', 'a', 'b']);
});

/* --------------------- paginación de la lista ----------------------- */

/** Un carrete de mentira: para encadenar páginas solo cuenta el id. */
function carrete(id: string): Album {
  return mapOverview({ ...FILA, id }, null);
}

test('mergeAlbums encadena páginas en orden', () => {
  const pagina1 = [carrete('a1'), carrete('a2')];
  const pagina2 = [carrete('a3'), carrete('a4')];
  assert.deepEqual(mergeAlbums(pagina1, pagina2).map((a) => a.id), ['a1', 'a2', 'a3', 'a4']);
});

test('un carrete creado entre dos páginas no se duplica al desplazarse', () => {
  /* El caso real: la lista va por fecha descendente, así que crear un carrete
   * empuja todo hacia abajo y el último de la página 1 reaparece en la 2. */
  const enPantalla = [carrete('nuevo'), carrete('a1'), carrete('a2')];
  const siguiente = [carrete('a2'), carrete('a3')];
  assert.deepEqual(mergeAlbums(enPantalla, siguiente).map((a) => a.id), ['nuevo', 'a1', 'a2', 'a3']);
});

test('pedir dos veces la misma página no duplica carretes', () => {
  const pagina = [carrete('a1'), carrete('a2')];
  assert.deepEqual(mergeAlbums(pagina, pagina).map((a) => a.id), ['a1', 'a2']);
});

test('una página vacía deja la lista intacta y es el final del recorrido', () => {
  const pagina = [carrete('a1')];
  assert.equal(mergeAlbums(pagina, []), pagina, 'sin nada nuevo se devuelve la misma lista');
});
