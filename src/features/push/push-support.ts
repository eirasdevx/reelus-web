/* -------------- ¿se le puede ofrecer el aviso a esta persona? ------------- *
 *  Módulo puro: recibe el estado del navegador ya medido y decide qué hacer.
 *  Lo que toca `navigator` de verdad está en `subscribe.ts`, para que esto se
 *  pueda probar sin navegador.
 *
 *  LA REGLA QUE MANDA SOBRE TODAS: el permiso de notificaciones SOLO SE PIDE
 *  UNA VEZ. Si la persona dice que no, el navegador no vuelve a preguntar
 *  nunca más —ni aunque la app insista— y recuperarlo exige ir a los ajustes
 *  del navegador a mano, que no lo va a hacer nadie. Así que no se pide al
 *  cargar la página, cuando todavía no se sabe qué es esto: se pide dentro del
 *  primer carrete, que es cuando la pregunta tiene sentido y se responde que
 *  sí.
 *
 *  EL CASO DE iOS, que es el que obliga a la mitad de este archivo: Safari solo
 *  entrega push a las webs añadidas a la pantalla de inicio. Y no es que falle
 *  el envío — es que `PushManager` NI SIQUIERA EXISTE mientras la web se mire
 *  desde el navegador. Por eso a un iPhone sin instalar no se le puede ofrecer
 *  nada: hay que explicarle antes cómo instalarla.
 * ------------------------------------------------------------------------- */

/** El permiso tal y como lo cuenta el navegador. */
export type PermisoPush = 'default' | 'granted' | 'denied';

export type EntornoPush = {
  /** ¿Existen Service Worker y PushManager? En iOS sin instalar, no. */
  soportaPush: boolean;
  /** iPhone o iPad, incluido el iPad que se hace pasar por Mac. */
  esIOS: boolean;
  /** Abierta desde la pantalla de inicio, no desde el navegador. */
  instalada: boolean;
  permiso: PermisoPush;
  /** ¿Este dispositivo ya tiene una suscripción viva? */
  yaSuscrito: boolean;
};

export type AccionPush =
  /** Ni ofrecer ni explicar: o ya está, o este navegador no puede. */
  | 'ninguna'
  /** Se le puede proponer activar los avisos. */
  | 'ofrecer'
  /** Se le explica cómo añadir la app a la pantalla de inicio (iOS). */
  | 'instalar-ios'
  /** Dijo que no. No se puede volver a preguntar; solo explicar dónde se cambia. */
  | 'denegado';

/**
 * Qué hacer cuando alguien entra en su primer carrete.
 *
 * El orden de las comprobaciones no es casual: cada una tapa a la siguiente.
 */
export function accionPush(entorno: EntornoPush): AccionPush {
  // Ya está activo en este dispositivo: no hay nada que ofrecer ni que contar.
  if (entorno.yaSuscrito) return 'ninguna';

  /* Va ANTES que el soporte porque en iOS sin instalar no hay `PushManager`, y
   * si se mirara el soporte primero, el iPhone caería en "este navegador no
   * puede" — que es rotundamente falso y además es el caso que más nos
   * interesa recuperar. */
  if (entorno.esIOS && !entorno.instalada) return 'instalar-ios';

  if (!entorno.soportaPush) return 'ninguna';

  // Dijo que no en su momento. Ofrecer otra vez no sirve de nada: el navegador
  // ni siquiera enseñaría el diálogo.
  if (entorno.permiso === 'denied') return 'denegado';

  /* 'granted' sin suscripción también entra aquí: pasa cuando se limpian los
   * datos del sitio o cuando el navegador caduca la suscripción por su cuenta.
   * Ahí no hay que preguntar nada —el permiso ya está dado—, solo volver a
   * suscribir, y de eso se encarga quien llama. */
  return 'ofrecer';
}

/**
 * ¿Hace falta un gesto de la persona para seguir?
 *
 * Con el permiso ya concedido se puede suscribir en silencio. Con el permiso
 * sin decidir, el navegador exige que la llamada salga de un gesto: pedirlo
 * desde un `useEffect` o un temporizador lo rechaza sin más.
 */
export function necesitaGesto(permiso: PermisoPush): boolean {
  return permiso === 'default';
}

/**
 * La clave pública VAPID, del texto que se publica a los bytes que pide
 * `pushManager.subscribe`.
 *
 * Viaja en base64url —que cambia `+` por `-` y `/` por `_`, y se come el
 * relleno— porque tiene que caber en una variable de entorno y en una URL. El
 * navegador la quiere en crudo.
 */
export function claveVapidABytes(base64url: string): Uint8Array<ArrayBuffer> {
  const limpio = base64url.trim();
  if (!limpio) throw new Error('La clave VAPID pública está vacía.');

  const relleno = '='.repeat((4 - (limpio.length % 4)) % 4);
  const base64 = (limpio + relleno).replace(/-/g, '+').replace(/_/g, '/');

  const binario = atob(base64);
  /* El buffer se crea a mano en vez de con `new Uint8Array(n)` por el tipo:
   * `pushManager.subscribe` exige una vista sobre un ArrayBuffer de verdad, y
   * el constructor corto devuelve una vista sobre ArrayBufferLike —que podría
   * ser compartido— y TypeScript la rechaza. */
  const bytes = new Uint8Array(new ArrayBuffer(binario.length));
  for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i);

  /* Una clave VAPID pública son 65 bytes: el 0x04 que marca "punto sin
   * comprimir" y las dos coordenadas de 32. Comprobarlo aquí convierte un
   * despiste al copiar la variable de entorno —la privada en vez de la
   * pública, un recorte a medias— en un error que se entiende, en vez de en un
   * `InvalidAccessError` del navegador que no dice nada. */
  if (bytes.length !== 65 || bytes[0] !== 0x04) {
    throw new Error(`La clave VAPID pública no tiene la forma esperada (${bytes.length} bytes).`);
  }
  return bytes;
}
