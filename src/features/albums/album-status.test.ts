/* Estas pruebas cubren la lógica que puede REVELAR FOTOS ANTES DE TIEMPO, que
 * es el peor fallo posible de esta aplicación: enseñar el carrete de alguien
 * antes de la fecha no se puede deshacer. */

import test from 'node:test';
import assert from 'node:assert/strict';
import { albumStatus, lateUploadStillAccepted, LATE_UPLOAD_GRACE_MS } from './album-status.ts';

const AHORA = Date.parse('2026-06-01T20:00:00Z');
const YO = { uid: 'yo' };

function carrete(patch: Record<string, unknown> = {}) {
  return {
    limit: 30,
    revealAt: AHORA + 86_400_000,
    allowIncomplete: true,
    requirePhotoToView: false,
    members: [{ uid: 'yo', name: 'Yo' }, { uid: 'tu', name: 'Tú' }],
    counts: { yo: 0, tu: 0 },
    total: 0,
    ...patch,
  };
}

test('antes de la fecha no hay revelado, se dispare lo que se dispare', () => {
  const st = albumStatus(carrete({ counts: { yo: 5, tu: 7 }, total: 12 }), YO, AHORA);
  assert.equal(st.revealed, false);
  assert.equal(st.canSeePhotos, false);
  assert.equal(st.canShoot, true);
  assert.equal(st.mine, 5);
  assert.equal(st.left, 25);
});

test('en la fecha exacta ya está revelado: el límite es >=, no >', () => {
  const st = albumStatus(carrete({ revealAt: AHORA }), YO, AHORA);
  assert.equal(st.datePassed, true);
  assert.equal(st.revealed, true);
});

test('los contadores salen del servidor, no de las fotos descargadas', () => {
  // La tira viene paginada: `index` solo trae las dos primeras de trescientas.
  const st = albumStatus(carrete({
    counts: { yo: 12, tu: 288 }, total: 300,
    index: [{ uid: 'yo' }, { uid: 'tu' }],
  }), YO, AHORA);
  assert.equal(st.total, 300, 'contar sobre la página diría 2');
  assert.equal(st.mine, 12);
});

test('sin contadores del servidor se cae al índice (respuestas antiguas)', () => {
  const st = albumStatus(carrete({
    counts: null, total: 0,
    index: [{ uid: 'yo' }, { uid: 'tu' }, { uid: 'yo' }],
  }), YO, AHORA);
  assert.equal(st.total, 3);
  assert.equal(st.mine, 2);
});

test('esperar a todo el mundo: una persona sin disparar mantiene el carrete cerrado', () => {
  const st = albumStatus(carrete({
    revealAt: AHORA, allowIncomplete: false, counts: { yo: 3, tu: 0 }, total: 3,
  }), YO, AHORA);
  assert.equal(st.datePassed, true);
  assert.equal(st.revealed, false, 'falta que dispare "tu"');
  assert.deepEqual(st.missing.map((m) => m.uid), ['tu']);
  assert.equal(st.canSeePhotos, false);
});

test('la prórroga es SOLO para quien no ha disparado', () => {
  const abierto = carrete({ revealAt: AHORA, allowIncomplete: false, counts: { yo: 0, tu: 4 }, total: 4 });
  const yoQueFalto = albumStatus(abierto, YO, AHORA);
  assert.equal(yoQueFalto.inGrace, true);
  assert.equal(yoQueFalto.canShoot, true, 'tengo prórroga para desbloquear el álbum');

  const elQueYaDisparo = albumStatus(abierto, { uid: 'tu' }, AHORA);
  assert.equal(elQueYaDisparo.inGrace, false);
  assert.equal(elQueYaDisparo.canShoot, false, 'el carrete ya cerró para quien sí disparó');
});

test('aportar para mirar: sin foto propia no se ve nada aunque esté revelado', () => {
  const album = carrete({ revealAt: AHORA, requirePhotoToView: true, counts: { yo: 0, tu: 9 }, total: 9 });
  assert.equal(albumStatus(album, YO, AHORA).revealed, true);
  assert.equal(albumStatus(album, YO, AHORA).canSeePhotos, false);
  assert.equal(albumStatus(album, { uid: 'tu' }, AHORA).canSeePhotos, true);
});

test('con el carrete gastado no se puede disparar ni antes de la fecha', () => {
  const st = albumStatus(carrete({ limit: 12, counts: { yo: 12, tu: 0 }, total: 12 }), YO, AHORA);
  assert.equal(st.left, 0);
  assert.equal(st.canShoot, false);
});

test('quien no figura en los contadores cuenta como que no ha disparado', () => {
  // Alguien que acaba de entrar: Realtime lo añade antes de saber su nombre.
  const st = albumStatus(carrete({
    revealAt: AHORA, allowIncomplete: false,
    members: [{ uid: 'yo', name: 'Yo' }, { uid: 'nuevo', name: 'Participante' }],
    counts: { yo: 2 }, total: 2,
  }), YO, AHORA);
  assert.equal(st.revealed, false);
  assert.deepEqual(st.missing.map((m) => m.uid), ['nuevo']);
});

/* --------------------- el disparo de medianoche --------------------- */

test('una foto disparada antes del cierre entra dentro de la prórroga', () => {
  const album = { revealAt: AHORA };
  assert.equal(lateUploadStillAccepted(album, AHORA - 60_000, AHORA + 3 * 60_000), true);
});

test('pasada la ventana ya no entra, por mucho que declare haberse disparado antes', () => {
  const album = { revealAt: AHORA };
  assert.equal(lateUploadStillAccepted(album, AHORA - 60_000, AHORA + LATE_UPLOAD_GRACE_MS + 1), false);
});

test('una foto disparada DESPUÉS del cierre no entra ni dentro de la ventana', () => {
  const album = { revealAt: AHORA };
  assert.equal(lateUploadStillAccepted(album, AHORA + 60_000, AHORA + 2 * 60_000), false);
});

test('con el carrete abierto siempre se acepta', () => {
  const album = { revealAt: AHORA + 3_600_000 };
  assert.equal(lateUploadStillAccepted(album, AHORA, AHORA), true);
});
