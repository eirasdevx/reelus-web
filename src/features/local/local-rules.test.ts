import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deriveCaptureId, normalizeAlbumName } from './local-rules.ts';

test('normalizeAlbumName limpia espacios y respeta el largo', () => {
  assert.equal(normalizeAlbumName('  Verano   en  Cádiz '), 'Verano en Cádiz');
  assert.equal(normalizeAlbumName(''), null);
  assert.equal(normalizeAlbumName('   '), null);
  assert.equal(normalizeAlbumName('x'.repeat(60))?.length, 60);
  assert.equal(normalizeAlbumName('x'.repeat(61)), null);
});

test('normalizeAlbumName rechaza caracteres de control', () => {
  assert.equal(normalizeAlbumName('hola\u0007'), null);
  assert.equal(normalizeAlbumName('a\u0000b'), null);
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

test('deriveCaptureId es un uuid v5 estable por foto y carrete', async () => {
  const foto = '6f1d1c1e-0d4b-4b8e-9d0a-3c1f2a6b7e10';
  const carreteA = 'a0a0a0a0-1111-4222-8333-444455556666';
  const carreteB = 'b0b0b0b0-1111-4222-8333-444455556666';
  const a1 = await deriveCaptureId(foto, carreteA);
  const a2 = await deriveCaptureId(foto, carreteA);
  const b = await deriveCaptureId(foto, carreteB);
  assert.match(a1, UUID);
  assert.equal(a1, a2);
  assert.notEqual(a1, b);
  // Con guiones o sin ellos, la misma foto es la misma foto.
  assert.equal(await deriveCaptureId(foto.replace(/-/g, ''), carreteA), a1);
});
