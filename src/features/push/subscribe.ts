import { supabase } from '@/services/supabase/client';
import { backendSupports } from '@/services/supabase/repository';
import { logEvent } from '@/services/observability/log';
import {
  accionPush, claveVapidABytes, type AccionPush, type EntornoPush, type PermisoPush,
} from './push-support';

/* ------------------ el trato con el navegador y con la base -------------- *
 *  La parte sucia: aquí se mira `navigator`, se pide el permiso y se guarda la
 *  suscripción. La decisión de SI ofrecerlo vive en `push-support.ts`, que es
 *  puro y tiene tests.
 *
 *  La clave pública VAPID viaja en el bundle a propósito: es pública, no es un
 *  secreto y el navegador la necesita para suscribirse. La PRIVADA no está en
 *  este proyecto por ninguna parte —vive como secreto de la Edge Function— y
 *  no debe acabar nunca en una variable NEXT_PUBLIC_.
 * ------------------------------------------------------------------------ */

const CLAVE_PUBLICA = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? '';

/** La publica la migración 011. Sin ella no hay dónde guardar la suscripción. */
const CAPACIDAD = 'push_reveal:v1';

function permisoActual(): PermisoPush {
  if (typeof Notification === 'undefined') return 'default';
  return Notification.permission as PermisoPush;
}

/** iPhone y iPad, incluido el iPad moderno que dice ser un Mac. */
function esIOS(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(ua)) return true;
  // iPadOS 13+ se anuncia como Mac: lo delata que la pantalla sea táctil.
  return navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
}

/** Abierta desde la pantalla de inicio y no desde el navegador. */
function instalada(): boolean {
  if (typeof window === 'undefined') return false;
  // `standalone` es lo único que responde en Safari; el resto usa display-mode.
  const iosStandalone = (window.navigator as Navigator & { standalone?: boolean }).standalone;
  return iosStandalone === true || window.matchMedia?.('(display-mode: standalone)').matches === true;
}

function soportaPush(): boolean {
  return typeof navigator !== 'undefined'
    && 'serviceWorker' in navigator
    && typeof window !== 'undefined'
    && 'PushManager' in window;
}

/** La suscripción viva de ESTE navegador, si la hay. */
async function suscripcionActual(): Promise<PushSubscription | null> {
  if (!soportaPush()) return null;
  try {
    /* `getRegistration()` y no `ready`. `ready` es una promesa que NO SE
     * RESUELVE NUNCA mientras no haya un Service Worker activo, y eso pasa en
     * dos sitios reales: en `next dev`, donde el registro está desactivado a
     * propósito, y en los primeros instantes de una visita nueva. Con `ready`
     * esta función se quedaba colgada para siempre y con ella todo lo que la
     * espera, así que la pantalla de ajustes no llegaba a decir nunca en qué
     * estado están los avisos. */
    const registro = await navigator.serviceWorker.getRegistration();
    return (await registro?.pushManager.getSubscription()) ?? null;
  } catch {
    return null;
  }
}

/** El estado de este navegador, medido de verdad. */
export async function entornoPush(): Promise<EntornoPush> {
  return {
    soportaPush: soportaPush(),
    esIOS: esIOS(),
    instalada: instalada(),
    permiso: permisoActual(),
    yaSuscrito: (await suscripcionActual()) !== null,
  };
}

export type EstadoPush = {
  entorno: EntornoPush;
  /** Qué toca hacer con esta persona. Ver `accionPush`. */
  accion: AccionPush;
  /**
   * ¿Están puestas las dos mitades? Hace falta la clave VAPID en el bundle Y la
   * migración 011 aplicada. Cualquiera de las dos a medias y no se ofrece nada:
   * sin clave el navegador no puede suscribirse, y sin la 011 la suscripción se
   * guardaría en una tabla que no existe —el botón fallaría sin poder explicar
   * por qué—.
   */
  configurado: boolean;
};

/**
 * Todo lo que hace falta para pintar la oferta del carrete y el interruptor de
 * ajustes, medido de una sola pasada.
 *
 * Devuelve el entorno además de la acción porque las dos pantallas necesitan
 * cosas distintas: la oferta solo mira `accion`, pero el interruptor tiene que
 * saber si este dispositivo YA está suscrito, y eso `accionPush` lo resume en
 * 'ninguna' junto con "este navegador no puede".
 */
export async function estadoPush(): Promise<EstadoPush> {
  const entorno = await entornoPush();
  // Más vale callar que enseñar un botón que va a fallar. La capacidad solo se
  // pregunta si hay clave: sin ella no hay nada que ofrecer de todas formas, y
  // así no se gasta una consulta en cada carrete.
  const configurado = !!CLAVE_PUBLICA && await backendSupports(CAPACIDAD);
  return { entorno, configurado, accion: configurado ? accionPush(entorno) : 'ninguna' };
}

export type ResultadoActivar = 'activado' | 'denegado' | 'sin-soporte' | 'error';

/**
 * Activa los avisos en este dispositivo.
 *
 * TIENE QUE LLAMARSE DESDE UN GESTO de la persona (el `onClick` de un botón).
 * Los navegadores rechazan `Notification.requestPermission()` fuera de un gesto,
 * y Safari lo rechaza sin decir por qué.
 *
 * Y solo se llama cuando ya se ha explicado para qué sirve: si contesta que no,
 * no hay segunda oportunidad sin pasar por los ajustes del navegador.
 */
export async function activarAvisos(): Promise<ResultadoActivar> {
  /* AQUÍ NO SE COMPRUEBA `backendSupports`, y no es un olvido: cualquier `await`
   * metido entre el gesto y `Notification.requestPermission()` le hace perder a
   * Safari la activación de usuario, y entonces rechaza el permiso sin decir por
   * qué. Todo lo de antes de esa llamada tiene que ser SÍNCRONO. La capacidad ya
   * la mira `estadoPush()` al montar: si el backend no la tiene, este botón no
   * llega a existir. */
  if (!soportaPush() || !CLAVE_PUBLICA) return 'sin-soporte';

  try {
    const permiso = permisoActual() === 'granted'
      ? 'granted'
      : await Notification.requestPermission();
    if (permiso !== 'granted') return 'denegado';

    /* Aquí sí hay que esperar a que el Service Worker esté ACTIVO —es quien
     * va a recibir el push—, pero no a ciegas: `ready` no se resuelve nunca si
     * no hay ningún registro, y este botón se quedaría girando para siempre en
     * `next dev`. Con el registro en la mano, `ready` termina. */
    if (!(await navigator.serviceWorker.getRegistration())) return 'sin-soporte';
    const registro = await navigator.serviceWorker.ready;

    /* Si ya había una suscripción se reutiliza: el endpoint es el mismo y
     * volver a suscribirse no aporta nada. Lo que sí hace falta es guardarla
     * otra vez, porque puede que la fila se perdiera (otra cuenta en el mismo
     * navegador, datos borrados en el servidor). */
    const suscripcion = (await registro.pushManager.getSubscription())
      ?? await registro.pushManager.subscribe({
        // Obligatorio: nos comprometemos a que cada push enseñe una
        // notificación visible. Sin esto, Chrome rechaza la suscripción.
        userVisibleOnly: true,
        applicationServerKey: claveVapidABytes(CLAVE_PUBLICA),
      });

    return (await guardarSuscripcion(suscripcion)) ? 'activado' : 'error';
  } catch (error) {
    logEvent('push_subscribe_failed', { error: (error as Error)?.message });
    return 'error';
  }
}

/** Guarda la suscripción ENTERA: sin `p256dh` y `auth` no se puede cifrar el
 *  mensaje, y el estándar no admite enviarlo en claro. */
async function guardarSuscripcion(suscripcion: PushSubscription): Promise<boolean> {
  const datos = suscripcion.toJSON();
  const p256dh = datos.keys?.p256dh;
  const auth = datos.keys?.auth;
  if (!datos.endpoint || !p256dh || !auth) return false;

  const { data: { session } } = await supabase.auth.getSession();
  const uid = session?.user?.id;
  if (!uid) return false;

  /* `onConflict: 'endpoint'` porque volver a suscribirse en el mismo navegador
   * devuelve el MISMO endpoint: sin esto, cada visita insertaría una fila
   * duplicada y esa persona recibiría el aviso tantas veces como veces hubiera
   * entrado. Y si el navegador reasignó el endpoint a otra cuenta, el update
   * corrige el `user_id`. */
  const { error } = await supabase.from('push_subscriptions').upsert({
    endpoint: datos.endpoint,
    user_id: uid,
    p256dh,
    auth,
    // Solo para poder diagnosticar "en tal navegador no llegan": no se enseña
    // en ninguna pantalla.
    user_agent: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 300) : null,
  }, { onConflict: 'endpoint' });

  if (error) {
    logEvent('push_subscribe_failed', { error: error.message });
    return false;
  }
  return true;
}

/**
 * Desactiva los avisos en este dispositivo.
 *
 * Se retira la suscripción en el navegador Y se borra la fila. Si solo se
 * borrase la fila, el navegador seguiría suscrito y volvería a aparecer en
 * cuanto algo la guardara de nuevo; si solo se retirase la suscripción, la fila
 * muerta se quedaría hasta que un envío devolviera 410.
 */
export async function desactivarAvisos(): Promise<void> {
  const suscripcion = await suscripcionActual();
  if (!suscripcion) return;

  const endpoint = suscripcion.endpoint;
  try { await suscripcion.unsubscribe(); } catch { /* ya no estaba */ }

  const { error } = await supabase.from('push_subscriptions').delete().eq('endpoint', endpoint);
  if (error) logEvent('push_subscribe_failed', { error: error.message });
}

/**
 * Al abrir la app: si este dispositivo ya tenía los avisos puestos, se vuelve a
 * guardar la suscripción tal y como está ahora.
 *
 * No es redundante con haberla guardado el día que se activó. Cubre tres cosas
 * que pasan solas y que, sin esto, dejan a alguien creyendo que tiene avisos
 * cuando ya no le va a llegar ninguno:
 *
 *   · EL NAVEGADOR ROTA EL ENDPOINT por su cuenta (`pushsubscriptionchange`).
 *     Ese evento se dispara en el Service Worker, y desde allí no se puede
 *     escribir en la base: haría falta duplicar dentro la sesión de Supabase,
 *     que es justo lo que este proyecto evita. Al abrir la app sí hay sesión.
 *   · OTRA CUENTA EN EL MISMO NAVEGADOR. El endpoint es del dispositivo, no de
 *     la persona: el `upsert` por endpoint corrige el `user_id` y así los
 *     avisos dejan de irse a quien ya no está.
 *   · LA FILA SE PERDIÓ (se borró la cuenta, se relanzó el esquema). El
 *     navegador seguía suscrito y nadie lo sabía.
 *
 * Va en silencio: no pide permisos, no enseña nada y no despierta al navegador
 * si no había nada activado.
 */
export async function refrescarSuscripcion(): Promise<void> {
  if (!soportaPush() || !CLAVE_PUBLICA) return;
  if (permisoActual() !== 'granted') return;
  const suscripcion = await suscripcionActual();
  if (suscripcion) await guardarSuscripcion(suscripcion);
}
