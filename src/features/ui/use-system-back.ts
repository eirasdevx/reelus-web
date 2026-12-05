'use client';

/* ------------------- el "atrás" del sistema ---------------------------- *
 *  Instalada como PWA (`display: standalone`) no hay barra de navegador: el
 *  gesto de deslizar desde el borde y el botón físico de Android son lo ÚNICO
 *  que hay para volver. Y la app navega con estado de React, sin tocar el
 *  historial, así que ese gesto se encontraba con una sola entrada y CERRABA
 *  LA APP ENTERA desde cualquier pantalla —estando dentro de un carrete, en el
 *  visor o a medio rellenar la ficha—.
 *
 *  CÓMO FUNCIONA. Mientras no se está en la pantalla de inicio, la app deja
 *  UNA entrada de guardia en el historial. El gesto se come esa guardia, aquí
 *  se retrocede un nivel dentro de la app y, si todavía no se ha llegado al
 *  inicio, se pone otra guardia para el gesto siguiente. Desde el inicio no
 *  hay guardia y el gesto sí cierra la app, que es lo que espera cualquiera.
 *
 *  POR QUÉ UNA SOLA GUARDIA Y NO UNA PILA. Una entrada por nivel obliga a
 *  cuadrar dos pilas —la del historial y la de la app— cada vez que se vuelve
 *  con la flecha de la cabecera, y descuadrarlas deja gestos que no hacen
 *  nada. Con una única guardia solo hay dos estados posibles y el retroceso
 *  real lo decide siempre la app.
 *
 *  VOLVER CON LA FLECHA DE LA CABECERA. Si se llega al inicio por la interfaz,
 *  la guardia sobra: se retira con un `history.back()`. Eso dispara un
 *  `popstate` que llama a `onBack` estando ya en el inicio, donde no hace
 *  nada. Sin retirarla, el gesto siguiente se la comería sin que pasara nada
 *  visible y habría que deslizar dos veces para salir.
 * ---------------------------------------------------------------------- */

import { useEffect, useRef } from 'react';

/**
 * @param atRoot  `true` cuando la pantalla actual es la de inicio, donde el
 *                gesto debe cerrar la app en vez de navegar.
 * @param onBack  Retrocede un nivel. Es lo mismo que hace la flecha de la
 *                cabecera de esa pantalla; en la raíz no tiene que hacer nada.
 */
export function useSystemBack(atRoot: boolean, onBack: () => void): void {
  /* `onBack` se rehace en cada render (cierra sobre el estado de la vista),
   * pero el listener se registra UNA vez: sin esta referencia habría que
   * volver a suscribirse en cada render y se perderían gestos por el camino.
   * Se actualiza en un efecto y no durante el render, que es lo que pide React
   * para que la referencia nunca se lea a medio pintar. */
  const backRef = useRef(onBack);
  useEffect(() => { backRef.current = onBack; });

  /** ¿Hay una guardia puesta ahora mismo? */
  const guard = useRef(false);

  useEffect(() => {
    const onPop = () => {
      // El gesto acaba de consumir la guardia: ya no está.
      guard.current = false;
      backRef.current();
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    if (!atRoot && !guard.current) {
      guard.current = true;
      window.history.pushState({ carretazo: 'guardia' }, '');
    } else if (atRoot && guard.current) {
      guard.current = false;
      window.history.back();
    }
  }, [atRoot]);
}
