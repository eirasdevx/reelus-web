/* Estas pruebas cubren EL REPARTO DEL ZOOM: qué parte de cada paso la hace el
 * sensor y qué parte hay que hacerla recortando. Importa porque las dos no
 * valen lo mismo: lo que hace el sensor sale gratis y lo que hace el recorte se
 * paga en píxeles que luego le faltan al archivo. */

import test from 'node:test';
import assert from 'node:assert/strict';
import { planZoom, zoomBase, zoomLabel, zoomStepsFor, ZOOM_STEPS } from './zoom.ts';

const CERCA = { min: 1, max: 8 } as const;

test('los pasos del mando, en orden y sin alejar', () => {
  assert.deepEqual([...ZOOM_STEPS], [1, 1.5, 2]);
  // Alejar necesita un cristal más ancho: ni se recorta ni se inventa.
  assert.ok(ZOOM_STEPS.every((s) => s >= 1));
});

test('la frontal se queda en 1×: ahí acercar sería solo recortar', () => {
  assert.deepEqual([...zoomStepsFor('user')], [1]);
  assert.deepEqual([...zoomStepsFor('environment')], [...ZOOM_STEPS]);
});

/* ------------------------- sin ayuda de la pista --------------------- */

test('sin capacidades, acercar lo hace entero el recorte', () => {
  assert.deepEqual(planZoom(2, null), { hardware: null, digital: 2 });
  assert.deepEqual(planZoom(1.5, null), { hardware: null, digital: 1.5 });
});

test('sin capacidades, 1× no le pide nada a nadie', () => {
  assert.deepEqual(planZoom(1, null), { hardware: null, digital: 1 });
});

/* --------------------------- con la pista ayudando ------------------- */

test('si la pista sabe acercar, no se recorta nada', () => {
  for (const step of [1.5, 2]) {
    const plan = planZoom(step, CERCA);
    assert.equal(plan.hardware, step, `${step}× no se le pidió a la pista`);
    assert.equal(plan.digital, 1, `${step}× recortó pudiendo no hacerlo`);
  }
});

test('volver a 1× es una ORDEN: la pista tiene que deshacer el acercamiento', () => {
  // Devolver aquí "nada que hacer" dejaba el 2× puesto al pulsar 1×.
  assert.equal(planZoom(1, CERCA).hardware, 1);
});

test('una pista que cuenta en tanto por ciento también se entiende', () => {
  // Hay implementaciones cuyo 1× es 100 en vez de 1: su mínimo ES su 1×.
  const porciento = { min: 100, max: 400 };
  assert.equal(zoomBase(porciento), 100);
  assert.deepEqual(planZoom(2, porciento), { hardware: 200, digital: 1 });
  assert.equal(planZoom(1, porciento).hardware, 100);
});

test('lo que la pista no alcanza lo termina el recorte', () => {
  // Una pista que solo llega a 1,5× y se le piden 2×.
  const plan = planZoom(2, { min: 1, max: 1.5 });
  assert.equal(plan.hardware, 1.5);
  assert.ok(Math.abs(plan.digital - 4 / 3) < 1e-9, `quedó ${plan.digital}`);
  // Y las dos cosas juntas dan el paso pedido, que es lo único que importa.
  assert.ok(Math.abs(plan.hardware! * plan.digital - 2) < 1e-9);
});

test('la rejilla de la pista se redondea HACIA ABAJO, y el resto lo pone el recorte', () => {
  // Pasarse de lo pedido no se puede corregir: el recorte solo acerca.
  const plan = planZoom(1.5, { min: 1, max: 8, step: 0.7 });
  assert.equal(plan.hardware, 1);
  assert.ok(Math.abs(plan.hardware! * plan.digital - 1.5) < 1e-9);
});

test('una pista que dice saber acercar pero no acerca no rompe nada', () => {
  assert.deepEqual(planZoom(2, { min: 1, max: 1 }), { hardware: null, digital: 2 });
});

test('el recorte nunca aleja: el resto es siempre 1 o más', () => {
  const casos = [null, CERCA, { min: 1, max: 1.2 }, { min: 0.5, max: 4 }, { min: 100, max: 400 }, { min: 1, max: 8, step: 0.5 }];
  for (const caps of casos) {
    for (const step of ZOOM_STEPS) {
      const plan = planZoom(step, caps);
      assert.ok(plan.digital >= 1, `caps ${JSON.stringify(caps)} @${step}× recortó al revés: ${plan.digital}`);
    }
  }
});

test('un paso absurdo no revienta el plan', () => {
  assert.deepEqual(planZoom(0, CERCA), { hardware: null, digital: 1 });
  assert.deepEqual(planZoom(Number.NaN, null), { hardware: null, digital: 1 });
});

/* ------------------------------ el rótulo ---------------------------- */

test('los pasos se escriben como aquí se escriben los decimales', () => {
  assert.deepEqual(ZOOM_STEPS.map(zoomLabel), ['1×', '1,5×', '2×']);
});
