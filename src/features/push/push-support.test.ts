/* El permiso de notificaciones se pide UNA vez en la vida de una instalación:
 * si se pide en mal momento y responden que no, esa persona se queda sin avisos
 * para siempre. Por eso esta decisión tiene tests y no está suelta en un
 * componente. */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  accionPush, claveVapidABytes, necesitaGesto, type EntornoPush,
} from './push-support.ts';

/** Un navegador de escritorio con todo a favor y nada decidido todavía. */
const BASE: EntornoPush = {
  soportaPush: true,
  esIOS: false,
  instalada: false,
  permiso: 'default',
  yaSuscrito: false,
};

const con = (cambios: Partial<EntornoPush>): EntornoPush => ({ ...BASE, ...cambios });

test('a quien puede recibir avisos y no los tiene, se le ofrece', () => {
  assert.equal(accionPush(BASE), 'ofrecer');
});

test('a quien ya está suscrito no se le molesta', () => {
  assert.equal(accionPush(con({ yaSuscrito: true })), 'ninguna');
  // Ni siquiera en iOS sin instalar: si está suscrito, es que puede.
  assert.equal(accionPush(con({ yaSuscrito: true, esIOS: true })), 'ninguna');
});

test('el iPhone sin instalar recibe la explicación, no el "no se puede"', () => {
  /* El caso que justifica el orden de las comprobaciones: en iOS sin instalar
   * `PushManager` no existe, así que `soportaPush` es false. Si eso se mirara
   * primero, al iPhone se le diría que su navegador no puede — cuando lo único
   * que le falta es añadir la app a la pantalla de inicio. */
  assert.equal(accionPush(con({ esIOS: true, soportaPush: false })), 'instalar-ios');
});

test('el iPhone ya instalado se trata como cualquier otro', () => {
  assert.equal(accionPush(con({ esIOS: true, instalada: true })), 'ofrecer');
});

test('quien dijo que no se distingue de quien no puede', () => {
  // Son dos mensajes distintos: a uno se le explica dónde se cambia, al otro
  // no se le cuenta nada.
  assert.equal(accionPush(con({ permiso: 'denied' })), 'denegado');
  assert.equal(accionPush(con({ soportaPush: false })), 'ninguna');
});

test('con el permiso dado pero sin suscripción, se vuelve a suscribir', () => {
  // Pasa al limpiar los datos del sitio o cuando el navegador la caduca solo.
  assert.equal(accionPush(con({ permiso: 'granted' })), 'ofrecer');
});

test('solo hace falta un gesto cuando el permiso está sin decidir', () => {
  assert.equal(necesitaGesto('default'), true);
  assert.equal(necesitaGesto('granted'), false);
  assert.equal(necesitaGesto('denied'), false);
});

/* ------------------------------ la clave ------------------------------ */

/** Una clave VAPID pública de verdad: 0x04 y 64 bytes de coordenadas. */
function claveDePrueba(): string {
  const bytes = new Uint8Array(65);
  bytes[0] = 0x04;
  for (let i = 1; i < 65; i++) bytes[i] = i;
  const binario = String.fromCharCode(...bytes);
  return Buffer.from(binario, 'binary').toString('base64')
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

test('la clave pública se convierte a los 65 bytes que pide el navegador', () => {
  const bytes = claveVapidABytes(claveDePrueba());
  assert.equal(bytes.length, 65);
  assert.equal(bytes[0], 0x04);
  assert.equal(bytes[64], 64);
});

test('el base64url se descodifica aunque no lleve relleno', () => {
  // Es como viaja en las variables de entorno: sin los '=' del final.
  const clave = claveDePrueba();
  assert.ok(!clave.includes('='));
  assert.doesNotThrow(() => claveVapidABytes(clave));
});

test('un espacio de más al copiar la variable no rompe nada', () => {
  assert.doesNotThrow(() => claveVapidABytes(`  ${claveDePrueba()}\n`));
});

test('una clave equivocada falla con un mensaje que se entiende', () => {
  // El despiste clásico: pegar la privada, que es más corta.
  assert.throws(() => claveVapidABytes('dGVzdA'), /no tiene la forma esperada/);
  assert.throws(() => claveVapidABytes(''), /vacía/);
});
