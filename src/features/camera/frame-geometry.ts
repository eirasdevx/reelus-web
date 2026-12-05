/* --------------------- la geometría del fotograma -------------------- *
 *  Las dos cuentas de las que depende que una foto hecha de pie sea un archivo
 *  de pie. Viven aquí, sin importar nada, porque son las únicas piezas del
 *  camino que se pueden probar sin cámara, sin canvas y sin navegador: todo lo
 *  demás es dibujar.
 *
 *  Las dos comparten una regla y ninguna la rompe nunca: LA FORMA DE LA FUENTE
 *  SE RESPETA. Ni se recorta para llenar una caja, ni se estira, ni se gira. Si
 *  entra un fotograma vertical, sale un rectángulo vertical.
 * --------------------------------------------------------------------- */

export type Size = { w: number; h: number };

/**
 * El tamaño del revelado: la fuente reducida hasta que su lado largo quepa en
 * `maxEdge`, conservando la forma.
 *
 * Nunca amplía. Ampliar no añade detalle —los píxeles se inventan— y sí añade
 * bytes, que en este proyecto se pagan dos veces: al subir y en cada descarga.
 */
export function fitInside(sw: number, sh: number, maxEdge: number): Size {
  if (!(sw > 0) || !(sh > 0) || !(maxEdge > 0)) return { w: 0, h: 0 };
  const scale = Math.min(1, maxEdge / Math.max(sw, sh));
  return {
    w: Math.max(1, Math.round(sw * scale)),
    h: Math.max(1, Math.round(sh * scale)),
  };
}

/**
 * La ventana del visor: el rectángulo más grande con la forma `aspect`
 * (ancho ÷ alto) que cabe ENTERO dentro del hueco disponible.
 *
 * Entero, y no el más pequeño que lo llena: así el visor enseña el fotograma
 * completo y lo que sobra del hueco se queda en negro. Es lo que hace que el
 * encuadre que se ve antes de disparar sea exactamente el que se guarda.
 */
export function fitBox(boxW: number, boxH: number, aspect: number): Size {
  if (!(boxW > 0) || !(boxH > 0) || !(aspect > 0)) return { w: 0, h: 0 };
  const w = Math.min(boxW, boxH * aspect);
  return { w: Math.round(w), h: Math.round(w / aspect) };
}

/**
 * LA FORMA QUE LE TOCA A LA FOTO SEGÚN CÓMO SE SOSTENGA EL MÓVIL: vertical de
 * pie, apaisada tumbado.
 *
 * Hace falta porque pedirle la forma a la pista no siempre funciona. A
 * `getUserMedia` se le piden 1080×1440 con el móvil de pie, pero un buen número
 * de terminales —Android sobre todo— devuelven su 4:3 apaisado y se quedan tan
 * anchos: la constraint es `ideal`, no una orden. El resultado era que la foto
 * salía tumbada aunque el móvil estuviera de pie, siempre.
 *
 * Así que la postura del terminal manda sobre lo que diga la pista: de las dos
 * formas posibles del fotograma —la suya y la suya girada— se toma la que
 * corresponde. Si la pista ya viene con esa forma, esto devuelve su propia
 * relación y no se recorta nada.
 */
export function uprightAspect(trackAspect: number, portrait: boolean): number {
  if (!(trackAspect > 0)) return portrait ? 3 / 4 : 4 / 3;
  const corto = Math.min(trackAspect, 1 / trackAspect);
  return portrait ? corto : 1 / corto;
}

/** Un trozo del fotograma de origen, en píxeles de la fuente. */
export type Rect = { x: number; y: number; w: number; h: number };

/**
 * El recorte CENTRADO con la forma `aspect` más grande que cabe en un fotograma
 * de `sw`×`sh`, encogido además por `zoom`.
 *
 * Es lo que convierte un fotograma apaisado de la cámara en la foto vertical
 * que se estaba encuadrando. Centrado y no desde una esquina porque el visor
 * enseña el resto del fotograma a los lados, atenuado: lo que se recorta es
 * simétrico, y así lo que se ve dentro del marco es exactamente lo que se
 * guarda.
 *
 * `zoom` es el ZOOM DIGITAL, y solo entra donde la pista no ha podido acercar
 * ella sola (`planZoom` en `zoom.ts`): a 2× se toma el cuadro central de la
 * mitad de lado, que es justo lo que el visor está enseñando ampliado. Acercar
 * así cuesta píxeles —a 2×, la cuarta parte— y el revelado no los devuelve
 * porque `fitInside` no amplía nunca: la foto sale más pequeña, y eso es
 * preferible a inventarla.
 */
export function cropRect(sw: number, sh: number, aspect: number, zoom = 1): Rect {
  if (!(sw > 0) || !(sh > 0)) return { x: 0, y: 0, w: 0, h: 0 };
  const z = zoom > 1 ? zoom : 1;
  const propia = sw / sh;
  // Se recorta por el lado que sobra y el otro se deja entero: nunca se amplía
  // el encuadre, solo se le quitan franjas.
  const largo = !(aspect > 0) ? sw : propia > aspect ? sh * aspect : sw;
  const alto = !(aspect > 0) ? sh : propia > aspect ? sh : sw / aspect;
  const w = largo / z;
  const h = alto / z;
  return {
    x: Math.round((sw - w) / 2),
    y: Math.round((sh - h) / 2),
    w: Math.max(1, Math.round(w)),
    h: Math.max(1, Math.round(h)),
  };
}

/** Las dos cajas del visor, en píxeles de pantalla. */
export type Viewfinder = {
  /** La ventana clara: el trozo del fotograma que se va a guardar. */
  win: Size;
  /** El fotograma ENTERO que entrega la pista, encajado en el hueco. Manda él:
   *  la ventana es un recorte suyo a su misma escala, nunca una ampliación. */
  frame: Size;
};

/**
 * EL VISOR: qué se pinta y de qué tamaño.
 *
 * MANDA EL FOTOGRAMA: lo que entrega la pista cabe ENTERO en el hueco, y la
 * ventana de la foto es un recorte suyo dibujado a esa misma escala. Nada se
 * amplía nunca: a 1×, un objeto ocupa en la pantalla la parte del campo de la
 * cámara que de verdad ocupa.
 *
 * ANTES MANDABA LA VENTANA —se llevaba el hueco entero y el fotograma se
 * pintaba a SU escala, saliéndose por los lados— y eso es un zoom, aunque no
 * se llame así: con una pista apaisada y el móvil de pie, dentro del marco
 * cabía el 56 % del ancho del fotograma estirado hasta llenar la pantalla, o
 * sea 1,8× de aumento que nadie había pedido. Era la causa de que la app
 * viera menos que la cámara del sistema con el mando en 1×.
 *
 * El precio es que en esos terminales la foto ya no llena la pantalla: si la
 * cámara solo sabe ver un rectángulo tumbado, un encuadre vertical es un trozo
 * suyo y se ve del tamaño que es. A cambio, lo que se ve es lo que hay: la
 * ventana clara marca lo que se va a guardar y alrededor, atenuado, está el
 * resto del campo. Y cuando la pista llega con la forma de la postura —iOS y
 * casi todo Android moderno— no hay nada que recortar, las dos cajas son la
 * misma y la foto sigue llenando el hueco como siempre.
 */
export function viewfinder(boxW: number, boxH: number, frameAspect: number, shotAspect: number): Viewfinder {
  const forma = shotAspect > 0 ? shotAspect : frameAspect;
  // Sin pista medida todavía no hay fotograma que encajar: manda la forma que
  // le toca a la postura, que es lo único que se sabe.
  if (!(frameAspect > 0)) {
    const win = fitBox(boxW, boxH, forma);
    return { win, frame: win };
  }
  const frame = fitBox(boxW, boxH, frameAspect);
  if (!frame.w) return { win: frame, frame };
  /* La ventana, dentro del fotograma y a su escala: se le quita franja por el
   * lado que sobra y el otro se deja entero. Es el mismo recorte que hará
   * `cropRect` sobre los píxeles al disparar, así que el marco enseña
   * exactamente lo que se guarda. */
  const win = frameAspect > forma
    ? { w: Math.round(frame.h * forma), h: frame.h }
    : { w: frame.w, h: Math.round(frame.w / forma) };
  return { win, frame };
}
