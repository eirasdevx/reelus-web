/* La caducidad de una firma es lo que decide si una foto se ve o se queda rota
 * para siempre en un dispositivo con la hora mal puesta, y también si se vuelve
 * a pagar el Egress de algo que ya estaba descargado. */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SIGNATURE_MARGIN_MS, signatureAlive, signatureExpiry, signatureLifetimeSeconds,
} from './signature.ts';

const base64url = (obj: unknown) =>
  Buffer.from(JSON.stringify(obj)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** Una URL firmada como las que devuelve Supabase Storage. */
function firmada(claims: Record<string, unknown>): string {
  const token = `${base64url({ alg: 'HS256', typ: 'JWT' })}.${base64url(claims)}.firma`;
  return `https://proyecto.supabase.co/storage/v1/object/sign/album-media/albums/a1/photos/p1.webp?token=${token}`;
}

const HORA = 3600;

test('la vida sale del token, no del reloj del dispositivo', () => {
  // El servidor firmó con SU hora: da igual cuál sea la del móvil.
  const url = firmada({ iat: 1_900_000_000, exp: 1_900_000_000 + 24 * HORA });
  assert.equal(signatureLifetimeSeconds(url), 24 * HORA);
});

test('un móvil con la hora atrasada un año NO da por viva una firma muerta', () => {
  const url = firmada({ iat: 1_900_000_000, exp: 1_900_000_000 + HORA });
  const relojMalo = Date.parse('2020-01-01T00:00:00Z'); // un año atrasado
  const until = signatureExpiry(url, 24 * HORA, relojMalo);

  // Vive una hora contada desde AHORA, no las 24 que se pidieron.
  assert.equal(until, relojMalo + HORA * 1000);
  assert.equal(signatureAlive(until, relojMalo + 30 * 60_000), true, 'a la media hora sigue sirviendo');
  assert.equal(signatureAlive(until, relojMalo + 59 * 60_000), false, 'al minuto 59 ya se descarta');
});

test('sin token legible se usa el TTL pedido', () => {
  const ahora = 1_000_000;
  assert.equal(signatureLifetimeSeconds('https://ejemplo/archivo.webp'), null);
  assert.equal(signatureExpiry('https://ejemplo/archivo.webp', 900, ahora), ahora + 900_000);
});

test('un token con basura dentro no revienta: se cae al TTL', () => {
  const ahora = 1_000_000;
  const url = 'https://ejemplo/x?token=no.es.un.jwt';
  assert.equal(signatureLifetimeSeconds(url), null);
  assert.equal(signatureExpiry(url, 300, ahora), ahora + 300_000);
});

test('una vida declarada absurda se descarta', () => {
  // Diez años: o el token miente o no es de Storage. En los dos casos, no.
  assert.equal(signatureLifetimeSeconds(firmada({ iat: 0, exp: 315_360_000 })), null);
  // Caducada antes de emitirse.
  assert.equal(signatureLifetimeSeconds(firmada({ iat: 100, exp: 50 })), null);
});

test('el margen evita empezar una descarga con una firma que muere a medias', () => {
  const until = 10_000_000;
  assert.equal(signatureAlive(until, until - SIGNATURE_MARGIN_MS - 1), true);
  assert.equal(signatureAlive(until, until - SIGNATURE_MARGIN_MS), false);
  assert.equal(signatureAlive(until, until + 1), false);
});

test('el token se localiza aunque no sea el primer parámetro', () => {
  const url = firmada({ iat: 1_900_000_000, exp: 1_900_000_000 + HORA }).replace('?token=', '?download=1&token=');
  assert.equal(signatureLifetimeSeconds(url), HORA);
});
