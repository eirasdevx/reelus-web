import test from 'node:test';
import assert from 'node:assert/strict';
import { belongsToUser, retryDelayMs } from './queue-policy.ts';

test('el backoff crece sin volverse agresivo', () => {
  assert.equal(retryDelayMs(0), 5_000);
  assert.equal(retryDelayMs(1), 10_000);
  assert.equal(retryDelayMs(4), 80_000);
  assert.equal(retryDelayMs(10), 300_000);
});

test('la cola visible queda aislada por usuario', () => {
  const mine = { userId: 'user-a' };
  const other = { userId: 'user-b' };

  assert.equal(belongsToUser(mine, 'user-a'), true);
  assert.equal(belongsToUser(other, 'user-a'), false);
  assert.equal(belongsToUser(other), true, 'sin filtro se mantiene la compatibilidad interna');
});
