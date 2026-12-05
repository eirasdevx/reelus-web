/* Estas pruebas cubren LA ORIENTACIÓN DE LA FOTOGRAFÍA, que es el fallo que se
 * vino a arreglar: la app guardaba siempre archivos apaisados aunque el móvil
 * estuviese de pie. Lo que se comprueba aquí no es el aspecto visual, son el
 * ancho y el alto REALES que va a tener el canvas —y por tanto el archivo—. */

import test from 'node:test';
import assert from 'node:assert/strict';
import { cropRect, fitBox, fitInside, uprightAspect, viewfinder } from './frame-geometry.ts';

/* ------------------------ el archivo que se guarda ------------------- */

test('una pista vertical produce un archivo vertical', () => {
  // Lo que entrega el móvil de pie: 1080×1440.
  const { w, h } = fitInside(1080, 1440, 960);
  assert.ok(h > w, `se esperaba vertical y salió ${w}×${h}`);
  assert.deepEqual({ w, h }, { w: 720, h: 960 });
});

test('una pista horizontal produce un archivo horizontal', () => {
  const { w, h } = fitInside(1440, 1080, 960);
  assert.ok(w > h, `se esperaba horizontal y salió ${w}×${h}`);
  assert.deepEqual({ w, h }, { w: 960, h: 720 });
});

test('girar el móvil solo intercambia los lados: la foto no engorda', () => {
  const dePie = fitInside(1080, 1440, 960);
  const tumbado = fitInside(1440, 1080, 960);
  assert.equal(dePie.w * dePie.h, tumbado.w * tumbado.h);
});

test('el lado largo manda, venga la pista con la forma que venga', () => {
  for (const [sw, sh] of [[1920, 1080], [1080, 1920], [1440, 1080], [640, 480], [1000, 1000]]) {
    const { w, h } = fitInside(sw, sh, 960);
    assert.ok(Math.max(w, h) <= 960, `${sw}×${sh} se fue a ${w}×${h}`);
  }
});

test('la forma se conserva: nada de estirar ni aplastar', () => {
  for (const [sw, sh] of [[1080, 1440], [1440, 1080], [1600, 1200], [720, 1280]]) {
    const { w, h } = fitInside(sw, sh, 960);
    // Un píxel de margen: los lados se redondean a entero.
    assert.ok(Math.abs(w / h - sw / sh) < 0.01, `${sw}×${sh} salió deformado como ${w}×${h}`);
  }
});

test('una cámara pequeña no se amplía: no se inventan píxeles', () => {
  assert.deepEqual(fitInside(640, 480, 960), { w: 640, h: 480 });
  assert.deepEqual(fitInside(480, 640, 960), { w: 480, h: 640 });
});

test('una fuente sin medidas no revela nada, en vez de dar un canvas de 0×0', () => {
  assert.deepEqual(fitInside(0, 0, 960), { w: 0, h: 0 });
  assert.deepEqual(fitInside(1080, 1440, 0), { w: 0, h: 0 });
});

/* --------------------------- la ventana del visor -------------------- */

test('el visor toma la forma de la pista, no la del hueco', () => {
  // Hueco apaisado (móvil de pie, pero el hueco es ancho) con pista vertical.
  const { w, h } = fitBox(400, 500, 1080 / 1440);
  assert.ok(h > w, `el visor salió apaisado: ${w}×${h}`);
  assert.ok(Math.abs(w / h - 0.75) < 0.01);
});

test('la ventana del visor cabe entera en el hueco: no se recorta nada', () => {
  const casos: [number, number, number][] = [
    [400, 700, 3 / 4], [700, 400, 3 / 4], [400, 700, 4 / 3], [360, 640, 1], [1000, 200, 16 / 9],
  ];
  for (const [boxW, boxH, aspect] of casos) {
    const { w, h } = fitBox(boxW, boxH, aspect);
    assert.ok(w <= boxW + 1 && h <= boxH + 1, `${boxW}×${boxH} @${aspect} se salió: ${w}×${h}`);
  }
});

test('el visor y la foto salen con la MISMA forma', () => {
  // Es la garantía de "lo que se ve es lo que se guarda": la ventana del visor
  // y el canvas del revelado salen los dos de la forma que toca a la postura.
  for (const [sw, sh] of [[1080, 1440], [1440, 1080], [1280, 720]]) {
    for (const dePie of [true, false]) {
      const forma = uprightAspect(sw / sh, dePie);
      const visor = fitBox(400, 700, forma);
      const trozo = cropRect(sw, sh, forma);
      const foto = fitInside(trozo.w, trozo.h, 960);
      assert.ok(Math.abs(visor.w / visor.h - foto.w / foto.h) < 0.01,
        `visor ${visor.w}×${visor.h} contra foto ${foto.w}×${foto.h}`);
    }
  }
});

test('un hueco todavía sin medir no da una ventana negativa', () => {
  assert.deepEqual(fitBox(0, 0, 3 / 4), { w: 0, h: 0 });
});

/* ------------- la postura del móvil manda sobre la de la pista ------- */

test('de pie sale vertical aunque la pista venga apaisada', () => {
  // El caso real: se piden 1080×1440 y el terminal entrega su 4:3 tumbado.
  const forma = uprightAspect(1280 / 960, true);
  assert.ok(forma < 1, `se esperaba vertical y salió ${forma}`);
  const trozo = cropRect(1280, 960, forma);
  assert.deepEqual(trozo, { x: 280, y: 0, w: 720, h: 960 });
  const foto = fitInside(trozo.w, trozo.h, 960);
  assert.deepEqual(foto, { w: 720, h: 960 });
});

test('tumbado sale apaisada aunque la pista venga vertical', () => {
  const forma = uprightAspect(1080 / 1440, false);
  assert.ok(forma > 1, `se esperaba apaisada y salió ${forma}`);
  const trozo = cropRect(1080, 1440, forma);
  assert.deepEqual(trozo, { x: 0, y: 315, w: 1080, h: 810 });
});

test('si la pista ya viene con la forma de la postura no se recorta nada', () => {
  const forma = uprightAspect(1080 / 1440, true);
  assert.deepEqual(cropRect(1080, 1440, forma), { x: 0, y: 0, w: 1080, h: 1440 });
  const apaisada = uprightAspect(1440 / 1080, false);
  assert.deepEqual(cropRect(1440, 1080, apaisada), { x: 0, y: 0, w: 1440, h: 1080 });
});

test('girar el móvil intercambia los lados de la foto, no su superficie', () => {
  const dePie = cropRect(1280, 960, uprightAspect(1280 / 960, true));
  const tumbado = cropRect(1280, 960, uprightAspect(1280 / 960, false));
  const a = fitInside(dePie.w, dePie.h, 960);
  const b = fitInside(tumbado.w, tumbado.h, 960);
  assert.deepEqual({ w: a.h, h: a.w }, { w: 960, h: 720 });
  assert.deepEqual(b, { w: 960, h: 720 });
});

test('el recorte siempre cabe dentro del fotograma de origen', () => {
  const casos: [number, number][] = [[1280, 960], [1080, 1440], [640, 480], [1920, 1080], [1000, 1000]];
  for (const [sw, sh] of casos) {
    for (const dePie of [true, false]) {
      const { x, y, w, h } = cropRect(sw, sh, uprightAspect(sw / sh, dePie));
      assert.ok(x >= 0 && y >= 0 && x + w <= sw && y + h <= sh,
        `${sw}×${sh} de pie=${dePie} se salió: ${x},${y} ${w}×${h}`);
    }
  }
});

test('una fuente sin medidas no da un recorte negativo', () => {
  assert.deepEqual(cropRect(0, 0, 3 / 4), { x: 0, y: 0, w: 0, h: 0 });
  assert.deepEqual(cropRect(1280, 960, 0), { x: 0, y: 0, w: 1280, h: 960 });
});

test('sin pista todavía medida se supone la forma de la postura', () => {
  assert.equal(uprightAspect(0, true), 3 / 4);
  assert.equal(uprightAspect(0, false), 4 / 3);
});

/* ---------------------- las dos cajas del visor ---------------------- *
 *  Manda el FOTOGRAMA: cabe entero en el hueco y la ventana de la foto es un
 *  recorte suyo a su misma escala. Nada se amplía, y por eso el visor no puede
 *  añadir un zoom que nadie ha pedido. */

test('el fotograma se lleva el hueco: no se amplía nada', () => {
  const casos: [number, number, number][] = [
    [393, 652, 4 / 3], [393, 652, 16 / 9], [393, 652, 3 / 4], [652, 393, 4 / 3], [360, 640, 1],
  ];
  for (const [boxW, boxH, pista] of casos) {
    const forma = uprightAspect(pista, boxH >= boxW);
    const { frame } = viewfinder(boxW, boxH, pista, forma);
    // Cabe entero, y toca uno de los dos lados: no hay hueco desaprovechado.
    assert.ok(frame.w <= boxW + 1 && frame.h <= boxH + 1, `${boxW}×${boxH} @${pista}: fotograma ${frame.w}×${frame.h}`);
    assert.ok(frame.w >= boxW - 1 || frame.h >= boxH - 1, `${boxW}×${boxH} @${pista}: fotograma pequeño ${frame.w}×${frame.h}`);
  }
});

test('el visor no acerca por su cuenta: la ventana nunca se sale del hueco', () => {
  // La regla que cierra el "zoom de partida": lo que se ve dentro del marco es
  // una parte del fotograma a su escala, jamás una ampliación suya.
  for (const pista of [4 / 3, 16 / 9, 3 / 4, 9 / 16, 1]) {
    for (const [boxW, boxH] of [[393, 652], [652, 393]] as [number, number][]) {
      const { win } = viewfinder(boxW, boxH, pista, uprightAspect(pista, boxH >= boxW));
      assert.ok(win.w <= boxW + 1 && win.h <= boxH + 1,
        `pista ${pista} en ${boxW}×${boxH}: ventana ${win.w}×${win.h} se sale`);
    }
  }
});

test('la ventana conserva la forma del disparo: es lo que se guarda', () => {
  for (const pista of [4 / 3, 16 / 9, 3 / 4, 1]) {
    for (const dePie of [true, false]) {
      const forma = uprightAspect(pista, dePie);
      const { win } = viewfinder(393, 652, pista, forma);
      assert.ok(Math.abs(win.w / win.h - forma) < 0.02,
        `pista ${pista} de pie=${dePie}: ventana ${win.w}×${win.h} contra forma ${forma}`);
    }
  }
});

test('el fotograma contiene la ventana, y comparten la escala', () => {
  // La ventana es un recorte del fotograma: el lado por el que NO se recorta es
  // el mismo en los dos, y por el otro el fotograma es mayor o igual.
  for (const pista of [4 / 3, 16 / 9, 3 / 4, 9 / 16, 1]) {
    for (const dePie of [true, false]) {
      const { win, frame } = viewfinder(393, 652, pista, uprightAspect(pista, dePie));
      assert.ok(frame.w >= win.w - 1 && frame.h >= win.h - 1,
        `pista ${pista} de pie=${dePie}: fotograma ${frame.w}×${frame.h} menor que ventana ${win.w}×${win.h}`);
      assert.ok(Math.abs(frame.w - win.w) <= 1 || Math.abs(frame.h - win.h) <= 1,
        `pista ${pista} de pie=${dePie}: no comparten ningún lado`);
      assert.ok(Math.abs(frame.w / frame.h - pista) < 0.02, `el fotograma se deformó: ${frame.w}×${frame.h}`);
    }
  }
});

test('con la pista ya en la forma de la postura, las dos cajas son la misma', () => {
  // El caso bueno, y el que persigue la petición de la pista: no se recorta
  // nada, así que no hay campo que quede fuera de la foto.
  const forma = uprightAspect(3 / 4, true);
  const { win, frame } = viewfinder(393, 652, 3 / 4, forma);
  assert.deepEqual(frame, win);
  assert.equal(win.w, 393);
});

test('con una pista apaisada y el móvil de pie, el campo se ve entero', () => {
  // El caso que antes se veía acercado 1,8×: el fotograma es más ancho que
  // alto, así que se lleva el ancho del hueco y la ventana vertical es un
  // trozo suyo. Lo que queda fuera del marco se sigue viendo, atenuado.
  const forma = uprightAspect(4 / 3, true);
  const { win, frame } = viewfinder(393, 652, 4 / 3, forma);
  assert.equal(frame.w, 393);
  assert.ok(win.w < frame.w, `la ventana no es un recorte: ${win.w} contra ${frame.w}`);
  assert.equal(win.h, frame.h);
  // Y a esa escala, la ventana enseña el 56 % del ancho del fotograma: el
  // recorte del encuadre vertical, sin un aumento encima.
  assert.ok(Math.abs(win.w / frame.w - 0.5625) < 0.01, `dentro del marco cabe ${win.w / frame.w}`);
});

test('un hueco todavía sin medir no da cajas negativas', () => {
  assert.deepEqual(viewfinder(0, 0, 3 / 4, 3 / 4), { win: { w: 0, h: 0 }, frame: { w: 0, h: 0 } });
});

test('sin forma de disparo la ventana es el fotograma entero', () => {
  const { win, frame } = viewfinder(400, 700, 4 / 3, 0);
  assert.deepEqual(frame, win);
});

/* ------------------------- el zoom que sale del recorte -------------- *
 *  Lo que la pista no ha sabido acercar lo hace `cropRect` recortando por el
 *  centro. Y cuesta píxeles: eso no se disimula, se comprueba. */

test('el zoom digital recorta por el centro, no por una esquina', () => {
  const sin = cropRect(1440, 1080, 3 / 4);
  const con = cropRect(1440, 1080, 3 / 4, 2);
  const centro = (r: { x: number; w: number; y: number; h: number }) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
  // Medio píxel de margen: los lados se redondean a entero.
  assert.ok(Math.abs(centro(con).x - centro(sin).x) <= 0.5, `se descentró en x: ${centro(con).x} contra ${centro(sin).x}`);
  assert.ok(Math.abs(centro(con).y - centro(sin).y) <= 0.5, `se descentró en y: ${centro(con).y} contra ${centro(sin).y}`);
});

test('a 2× el recorte tiene la mitad de lado, o sea la cuarta parte de superficie', () => {
  const sin = cropRect(1440, 1080, 3 / 4);
  const con = cropRect(1440, 1080, 3 / 4, 2);
  assert.deepEqual(con, { x: 518, y: 270, w: 405, h: 540 });
  assert.equal(con.w * 2, sin.w);
  assert.equal(con.h * 2, sin.h);
});

test('el zoom no cambia la forma de la foto: sigue mandando la postura', () => {
  for (const zoom of [1, 1.5, 2]) {
    const forma = uprightAspect(1440 / 1080, true);
    const trozo = cropRect(1440, 1080, forma, zoom);
    assert.ok(Math.abs(trozo.w / trozo.h - forma) < 0.01, `a ${zoom}× salió ${trozo.w}×${trozo.h}`);
  }
});

test('y el archivo sale más pequeño, porque revelar NO amplía', () => {
  // Es el precio del zoom digital, y está a la vista: 960 de lado largo a 1×,
  // la mitad a 2×. Inventar los píxeles que faltan sería engordar el archivo
  // sin añadir un solo detalle.
  const forma = uprightAspect(1440 / 1080, true);
  const uno = cropRect(1440, 1080, forma, 1);
  const dos = cropRect(1440, 1080, forma, 2);
  assert.deepEqual(fitInside(uno.w, uno.h, 960), { w: 720, h: 960 });
  assert.deepEqual(fitInside(dos.w, dos.h, 960), { w: 405, h: 540 });
});

test('el recorte con zoom sigue cabiendo dentro del fotograma', () => {
  for (const [sw, sh] of [[1440, 1080], [1080, 1440], [640, 480]]) {
    for (const zoom of [1, 1.5, 2]) {
      for (const dePie of [true, false]) {
        const { x, y, w, h } = cropRect(sw, sh, uprightAspect(sw / sh, dePie), zoom);
        assert.ok(x >= 0 && y >= 0 && x + w <= sw && y + h <= sh,
          `${sw}×${sh} a ${zoom}× se salió: ${x},${y} ${w}×${h}`);
      }
    }
  }
});

test('un zoom menor que 1 no aleja el recorte: eso lo tiene que hacer el objetivo', () => {
  assert.deepEqual(cropRect(1440, 1080, 3 / 4, 0.5), cropRect(1440, 1080, 3 / 4));
});
