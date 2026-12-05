/* Las cuentas del diagnóstico, contra los tres casos que el vídeo de prueba
 * puede estar enseñando. Si el veredicto de la pantalla se lee raro, el fallo
 * está aquí o en los números que le pasa el visor, y aquí se descarta primero. */

import test from 'node:test';
import assert from 'node:assert/strict';
import { framedFraction, longAspect, sensorCoverage } from './diagnostics.ts';

const cerca = (a: number, b: number, tol = 0.005) =>
  assert.ok(Math.abs(a - b) < tol, `${a} ≉ ${b}`);

test('longAspect tumba la forma: la postura no cambia el campo', () => {
  cerca(longAspect(1440, 1080), 4 / 3);
  cerca(longAspect(1080, 1440), 4 / 3);
  assert.equal(longAspect(0, 1080), 0);
});

test('sensorCoverage: un 16:9 sacado de un sensor 4:3 pierde el lado corto', () => {
  const c = sensorCoverage(4 / 3, 16 / 9);
  cerca(c.long, 1);
  cerca(c.short, (4 / 3) / (16 / 9)); // 0,75
});

test('sensorCoverage: entregar la forma del sensor no recorta nada', () => {
  const c = sensorCoverage(4 / 3, 4 / 3);
  cerca(c.long, 1);
  cerca(c.short, 1);
});

test('sensorCoverage: sin capabilities no se inventa recorte', () => {
  const c = sensorCoverage(0, 4 / 3);
  cerca(c.long, 1);
  cerca(c.short, 1);
});

/* EL CASO BUENO: la pista llega de pie con la forma del sensor y la ventana
 * cabe entera en el fotograma. Dentro del marco está todo lo que ve la cámara,
 * que es lo que hace la cámara del sistema a 1×. */
test('pista de pie 3:4 y ventana 3:4: no hay aumento', () => {
  const f = framedFraction({
    nativeAspect: 4 / 3,
    deliveredW: 1080, deliveredH: 1440,
    winW: 393, winH: 524, frameW: 393, frameH: 524,
    digital: 1,
  });
  cerca(f.x, 1);
  cerca(f.y, 1);
});

/* EL CASO DEL VÍDEO, HIPÓTESIS DEL VISOR: la pista no gira y llega apaisada
 * con el móvil de pie. La ventana se lleva el hueco entero y el fotograma se
 * pinta a su escala, así que dentro del marco cabe el 56 % del ancho. */
test('pista apaisada 4:3 con el móvil de pie: 1,78× de aumento por el visor', () => {
  const f = framedFraction({
    nativeAspect: 4 / 3,
    deliveredW: 1440, deliveredH: 1080,
    winW: 393, winH: 524, frameW: 699, frameH: 524,
    digital: 1,
  });
  cerca(f.browser.x, 1);
  cerca(f.viewfinder.x, 393 / 699);
  cerca(f.x, 0.562);
  cerca(1 / f.x, 1.78, 0.02);
});

/* EL CASO DEL VÍDEO, HIPÓTESIS DEL NAVEGADOR: la pista llega ya recortada a la
 * forma pedida —16:9 del sensor 4:3— y el visor no recorta nada más. El
 * fotograma parece correcto y el campo ya se ha ido. */
test('el navegador entrega un recorte 9:16 del sensor 4:3', () => {
  const f = framedFraction({
    nativeAspect: 4 / 3,
    deliveredW: 1080, deliveredH: 1920,
    winW: 393, winH: 699, frameW: 393, frameH: 699,
    digital: 1,
  });
  cerca(f.browser.x, 0.75);
  cerca(f.viewfinder.x, 1);
  cerca(f.x, 0.75);
});

test('el zoom del recorte entra en la cuenta', () => {
  const f = framedFraction({
    nativeAspect: 4 / 3,
    deliveredW: 1080, deliveredH: 1440,
    winW: 393, winH: 524, frameW: 393, frameH: 524,
    digital: 2,
  });
  cerca(f.x, 0.5);
  cerca(f.y, 0.5);
});

/* Los dos recortes se multiplican: es el único caso en el que arreglar uno
 * solo deja el vídeo casi igual. */
test('navegador y visor recortando a la vez', () => {
  const f = framedFraction({
    nativeAspect: 4 / 3,
    deliveredW: 1920, deliveredH: 1080,
    winW: 393, winH: 524, frameW: 932, frameH: 524,
    digital: 1,
  });
  cerca(f.browser.x, 1);
  cerca(f.browser.y, 0.75);
  cerca(f.viewfinder.x, 393 / 932);
  cerca(f.x, 0.422);
});
