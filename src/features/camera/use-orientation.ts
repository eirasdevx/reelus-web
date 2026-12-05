'use client';

/* ------------------- cómo está puesto el terminal -------------------- *
 *  Saber si el móvil está en vertical o en horizontal, y poder girarlo.
 *
 *  NO SE MIRA UNA SOLA FUENTE, PORQUE NINGUNA ESTÁ EN TODAS PARTES:
 *
 *  1. `screen.orientation.type` es la respuesta buena —dice el ángulo real del
 *     terminal, no el tamaño de la ventana— pero en iOS no existe hasta 16.4.
 *  2. La media query `(orientation: portrait)` la entienden todos los
 *     navegadores móviles vivos, y es la que gobierna el propio CSS.
 *  3. Comparar `innerHeight` con `innerWidth` es el último recurso. Va el
 *     último a propósito: con el teclado abierto, con la barra del navegador
 *     encogiéndose o durante el propio giro, esas dos medidas mienten un rato.
 *
 *  El giro tampoco avisa por un único evento: `screen.orientation` emite
 *  `change`, iOS antiguo emite `orientationchange` en `window`, y hay
 *  terminales donde lo único que llega a tiempo es el `resize`. Se escuchan los
 *  cuatro y se vuelve a leer con la cascada de arriba; el estado solo cambia si
 *  el resultado cambia, así que oír lo mismo cuatro veces no repinta nada.
 * --------------------------------------------------------------------- */

import { useEffect, useState } from 'react';

export type Orientation = 'portrait' | 'landscape';

/** La orientación AHORA MISMO, por el camino más fiable que haya. */
export function readOrientation(): Orientation {
  if (typeof window === 'undefined') return 'portrait';

  const tipo = window.screen?.orientation?.type;
  if (typeof tipo === 'string') return tipo.startsWith('portrait') ? 'portrait' : 'landscape';

  try {
    const mq = window.matchMedia?.('(orientation: portrait)');
    if (mq) return mq.matches ? 'portrait' : 'landscape';
  } catch { /* matchMedia con una consulta que no entiende: se sigue bajando */ }

  return window.innerHeight >= window.innerWidth ? 'portrait' : 'landscape';
}

/** La orientación del terminal, al día. */
export function useOrientation(): Orientation {
  const [orientation, setOrientation] = useState<Orientation>(readOrientation);

  useEffect(() => {
    const update = () => setOrientation((prev) => {
      const next = readOrientation();
      return next === prev ? prev : next;
    });

    const so = window.screen?.orientation;
    const mq = typeof window.matchMedia === 'function' ? window.matchMedia('(orientation: portrait)') : null;
    so?.addEventListener?.('change', update);
    mq?.addEventListener?.('change', update);
    window.addEventListener('orientationchange', update);
    window.addEventListener('resize', update);
    /* Entre el primer render y este efecto puede haber dado tiempo a girar. */
    update();

    return () => {
      so?.removeEventListener?.('change', update);
      mq?.removeEventListener?.('change', update);
      window.removeEventListener('orientationchange', update);
      window.removeEventListener('resize', update);
    };
  }, []);

  return orientation;
}

/**
 * Deja girar la pantalla mientras dure `active`.
 *
 * El manifiesto declara la app en vertical (`orientation: 'portrait'`), que es
 * lo que quiere el resto de pantallas: una lista de carretes tumbada no aporta
 * nada. Pero el visor SÍ tiene que poder girar, así que mientras está abierto
 * se pide permiso para cualquier orientación y al salir se devuelve el bloqueo.
 *
 * Solo cambia algo en la app instalada de Android, que es donde el manifiesto
 * manda. En una pestaña normal el navegador ya gira solo, y en iOS `lock` no
 * existe: las dos llamadas fallan en silencio y todo sigue igual.
 */
export function useFreeOrientation(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    /* `lock`/`unlock` no están en los tipos estándar de `ScreenOrientation`:
     * son la parte de la API que iOS no implementa. Se comprueban en tiempo de
     * ejecución, que es la única comprobación que sirve aquí. */
    const so = window.screen?.orientation as (ScreenOrientation & {
      lock?: (orientation: 'any') => Promise<void>;
      unlock?: () => void;
    }) | undefined;
    if (typeof so?.lock !== 'function') return;

    let done = false;
    const unlock = () => { try { so.unlock?.(); } catch { /* ya estaba suelta */ } };
    so.lock('any')
      // Si al resolverse ya se ha salido del visor, se suelta en el acto.
      .then(() => { if (done) unlock(); })
      .catch(() => { done = true; });

    return () => {
      if (done) return;
      done = true;
      unlock();
    };
  }, [active]);
}
