/* Una Server Action se puede llamar con un POST a pelo, sin pasar por la app.
 * Lo que aquí se comprueba no es quién ve qué —eso lo decide la RLS y no se
 * duplica en JavaScript— sino que lo que llega tenga forma y tamaño de petición
 * antes de convertirse en trabajo para Supabase. */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_SIGN_BATCH, MAX_SIGN_TTL, MIN_SIGN_TTL, clampTtl, isMediaPath, sanitizeSignRequest,
} from './media-paths.ts';

const ALBUM = '3f8a1c2e-4b5d-6e7f-8a9b-0c1d2e3f4a5b';
const foto = (nombre: string) => `albums/${ALBUM}/photos/${nombre}`;

test('acepta las formas que existen en el bucket', () => {
  assert.ok(isMediaPath(foto('a1b2c3d4.webp')));
  // La miniatura no tiene fila propia en `photos`, pero sí ruta que firmar.
  assert.ok(isMediaPath(foto('a1b2c3d4-thumb.webp')));
  // Los .jpg de antes de la migración a WebP siguen ahí y hay que poder verlos.
  assert.ok(isMediaPath(foto('a1b2c3d4.jpg')));
  assert.ok(isMediaPath(`albums/${ALBUM}/cover-1712345678.webp`));
  // La portada con el nombre fijo de la primera versión.
  assert.ok(isMediaPath(`albums/${ALBUM}/cover.jpg`));
});

test('rechaza lo que no es una ruta del bucket', () => {
  assert.equal(isMediaPath(''), false);
  assert.equal(isMediaPath(null), false);
  assert.equal(isMediaPath(42), false);
  // Sin álbum con forma de uuid no hay carpeta que valga.
  assert.equal(isMediaPath('albums/no-es-un-uuid/photos/a.webp'), false);
  // Otro bucket, u otra raíz.
  assert.equal(isMediaPath(`otros/${ALBUM}/photos/a.webp`), false);
  // Un nivel de más: la política distingue portada por la profundidad.
  assert.equal(isMediaPath(`albums/${ALBUM}/photos/sub/a.webp`), false);
  // Extensiones que el bucket no admite.
  assert.equal(isMediaPath(foto('a.svg')), false);
  assert.equal(isMediaPath(foto('a.webp.txt')), false);
});

test('no se puede salir de la carpeta del carrete', () => {
  assert.equal(isMediaPath(`albums/${ALBUM}/photos/../../otro/a.webp`), false);
  assert.equal(isMediaPath(`albums/${ALBUM}/../${ALBUM}/cover.webp`), false);
});

test('la vida de la firma se acota por los dos lados', () => {
  assert.equal(clampTtl(3600), 3600);
  assert.equal(clampTtl(1), MIN_SIGN_TTL);
  // Un año de firma es una credencial al portador de un año.
  assert.equal(clampTtl(365 * 24 * 3600), MAX_SIGN_TTL);
  assert.equal(clampTtl(-10), MIN_SIGN_TTL);
});

test('lo que no es un número usable cae al máximo, que es lo que pide la app', () => {
  assert.equal(clampTtl(undefined), MAX_SIGN_TTL);
  assert.equal(clampTtl('mucho'), MAX_SIGN_TTL);
  assert.equal(clampTtl(Number.NaN), MAX_SIGN_TTL);
  assert.equal(clampTtl(Number.POSITIVE_INFINITY), MAX_SIGN_TTL);
});

test('una ruta rara entre buenas no deja la tira entera sin fotos', () => {
  const { paths } = sanitizeSignRequest(
    [foto('a.webp'), 'basura', foto('b.webp'), null],
    MAX_SIGN_TTL,
  );
  assert.deepEqual(paths, [foto('a.webp'), foto('b.webp')]);
});

test('las repetidas se firman una sola vez', () => {
  const { paths } = sanitizeSignRequest([foto('a.webp'), foto('a.webp'), foto('a.webp')], 3600);
  assert.deepEqual(paths, [foto('a.webp')]);
});

test('nadie convierte una llamada en diez mil firmas', () => {
  const muchas = Array.from({ length: 5000 }, (_, i) => foto(`f${i}.webp`));
  const { paths } = sanitizeSignRequest(muchas, 3600);
  assert.equal(paths.length, MAX_SIGN_BATCH);
});

test('lo que no es una lista se trata como una petición vacía', () => {
  assert.deepEqual(sanitizeSignRequest(null, 3600).paths, []);
  assert.deepEqual(sanitizeSignRequest('albums/x/photos/a.webp', 3600).paths, []);
  assert.deepEqual(sanitizeSignRequest({ 0: foto('a.webp') }, 3600).paths, []);
});
