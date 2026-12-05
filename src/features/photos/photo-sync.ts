/* --------------------- el que vacía la cola de disparos --------------- *
 *  Recorre lo que haya pendiente en IndexedDB e intenta subirlo. Se dispara
 *  en los cuatro momentos en los que puede haber cambiado algo:
 *
 *    · al abrir la app (fotos de una sesión anterior que se cerró sin red),
 *    · cuando el navegador avisa de que hay conexión otra vez (`online`),
 *    · al volver a la pestaña (`visibilitychange`), porque `online` miente:
 *      dice que hay interfaz de red, no que se llegue a Supabase,
 *    · justo después de disparar.
 *
 *  De uno en uno y a propósito: en una fiesta con mala cobertura, lanzar diez
 *  subidas a la vez por una conexión mala las hace fallar a las diez.
 *
 *  Una foto rechazada por el servidor (carrete cerrado, límite gastado) sale de
 *  la cola: reintentarla eternamente sería gastar batería y datos para nada.
 *  Un fallo de red no la saca NUNCA: espera, con una pausa que va creciendo.
 * --------------------------------------------------------------------- */

import type { PhotoEntry } from '@/types/domain';
import { logEvent } from '@/services/observability/log';
import { recordFailure, recordRetry } from '@/services/observability/metrics';
import { allPending, remove, update, type PendingPhoto } from './photo-queue';
import { uploadPendingPhoto } from '@/services/supabase/repository';
import { retryDelayMs } from './queue-policy';

export type QueueState = {
  /** Fotos guardadas en el dispositivo que aún no están en el servidor. */
  pending: number;
  /** Hay una subida en marcha ahora mismo. */
  syncing: boolean;
  online: boolean;
};

export type SyncOutcome = {
  uploaded: { albumId: string; photo: PhotoEntry }[];
  rejected: { albumId: string; reason: string; closed: boolean }[];
};

/* ------------------------- estado observable ------------------------ */

let state: QueueState = { pending: 0, syncing: false, online: true };
const listeners = new Set<(s: QueueState) => void>();

export function queueState(): QueueState { return state; }

export function subscribeQueue(listener: (s: QueueState) => void): () => void {
  listeners.add(listener);
  listener(state);
  return () => { listeners.delete(listener); };
}

function setState(patch: Partial<QueueState>): void {
  const next = { ...state, ...patch };
  if (next.pending === state.pending && next.syncing === state.syncing && next.online === state.online) return;
  state = next;
  for (const listener of listeners) listener(state);
}

export async function refreshQueueCount(userId?: string): Promise<number> {
  const pending = (await allPending(userId)).length;
  setState({ pending });
  return pending;
}

export function markOnline(online: boolean): void { setState({ online }); }

/* --------------------------- el vaciado ----------------------------- */

let running: Promise<SyncOutcome> | null = null;
let runningUserId: string | null = null;

type LockMode = 'exclusive' | 'shared';
type LockOptions = { mode?: LockMode; ifAvailable?: boolean; steal?: boolean; signal?: AbortSignal };
type LockManagerLike = {
  request<T>(name: string, callback: () => Promise<T> | T): Promise<T>;
  request<T>(name: string, options: LockOptions, callback: (lock: unknown | null) => Promise<T> | T): Promise<T>;
};

function browserLocks(): LockManagerLike | null {
  if (typeof navigator === 'undefined') return null;
  const locks = (navigator as Navigator & { locks?: LockManagerLike }).locks;
  return locks ?? null;
}

/**
 * Intenta subir todo lo pendiente. Si ya hay un vaciado en marcha devuelve
 * ese mismo, para que cuatro disparadores a la vez no compitan por la cola.
 */
export function syncPending(userId: string): Promise<SyncOutcome> {
  if (running && runningUserId === userId) return running;
  const locks = browserLocks();
  runningUserId = userId;
  running = (locks
    ? locks.request(`carretazo-photo-sync:${userId}`, { ifAvailable: true }, (lock) =>
        lock ? drain(userId) : Promise.resolve({ uploaded: [], rejected: [] }))
    : drain(userId)
  ).finally(() => { running = null; runningUserId = null; });
  return running;
}

async function drain(userId: string): Promise<SyncOutcome> {
  const outcome: SyncOutcome = { uploaded: [], rejected: [] };
  const queue = await allPending(userId);
  setState({ pending: queue.length });
  if (!queue.length) return outcome;

  setState({ syncing: true });
  try {
    for (const item of queue) {
      // Todavía en su pausa: se deja para la próxima vuelta.
      if (item.nextAttemptAt > Date.now()) continue;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) break;

      await update(item.clientCaptureId, { status: 'uploading' });
      if (item.retryCount > 0) recordRetry();

      let result;
      try {
        result = await uploadPendingPhoto(item);
      } catch (error) {
        result = { kind: 'retry' as const, reason: error instanceof Error ? error.message : 'error' };
      }

      if (result.kind === 'ok') {
        await remove(item.clientCaptureId);
        outcome.uploaded.push({ albumId: item.albumId, photo: result.photo });
      } else if (result.kind === 'rejected') {
        await remove(item.clientCaptureId);
        outcome.rejected.push({ albumId: item.albumId, reason: result.reason, closed: result.closed });
        recordFailure();
      } else {
        recordFailure();
        await markFailed(item, result.reason);
        // Si esta ha fallado por red, las siguientes también: no se insiste.
        break;
      }
    }
  } finally {
    setState({ syncing: false });
    await refreshQueueCount(userId);
  }

  if (outcome.uploaded.length) {
    logEvent('photo_queue_drained', { subidas: outcome.uploaded.length, rechazadas: outcome.rejected.length });
  }
  return outcome;
}

/**
 * Sube una foto que NO se ha podido meter en la cola.
 *
 * Pasa en navegación privada estricta y en algún WebView, donde IndexedDB no
 * está disponible. Sin cola no hay reintentos ni recuperación: este intento es
 * la única oportunidad que tiene esa fotografía, así que se hace igualmente en
 * vez de darla por perdida sin haberlo probado.
 */
export async function uploadWithoutQueue(item: PendingPhoto): Promise<SyncOutcome> {
  const outcome: SyncOutcome = { uploaded: [], rejected: [] };
  try {
    const result = await uploadPendingPhoto(item);
    if (result.kind === 'ok') {
      outcome.uploaded.push({ albumId: item.albumId, photo: result.photo });
      return outcome;
    }
    if (result.kind === 'rejected') {
      outcome.rejected.push({ albumId: item.albumId, reason: result.reason, closed: result.closed });
    }
  } catch { /* se cuenta como fallo abajo */ }
  recordFailure();
  logEvent('photo_queue_unavailable', { albumId: item.albumId, subida: false });
  return outcome;
}

async function markFailed(item: PendingPhoto, reason: string): Promise<void> {
  const retryCount = item.retryCount + 1;
  await update(item.clientCaptureId, {
    status: 'failed',
    retryCount,
    nextAttemptAt: Date.now() + retryDelayMs(retryCount),
    lastError: reason.slice(0, 120),
  });
  logEvent('photo_queue_failed', { intento: retryCount, albumId: item.albumId });
}

/* ------------------------- los disparadores ------------------------- */

/**
 * Engancha los avisos del navegador. Devuelve la función para soltarlos, que
 * es lo que evita dejar escuchas colgando al desmontar.
 */
export function watchConnection(userId: string, onDrained: (outcome: SyncOutcome) => void): () => void {
  if (typeof window === 'undefined') return () => {};

  const trigger = () => { void syncPending(userId).then((outcome) => { if (outcome.uploaded.length || outcome.rejected.length) onDrained(outcome); }); };

  const online = () => { markOnline(true); trigger(); };
  const offline = () => markOnline(false);
  const visible = () => { if (document.visibilityState === 'visible') trigger(); };

  markOnline(navigator.onLine !== false);
  window.addEventListener('online', online);
  window.addEventListener('offline', offline);
  document.addEventListener('visibilitychange', visible);

  /* Background Sync es una MEJORA, nunca el plan principal: no existe en iOS,
   * que es donde más falta hace. Si está, el Service Worker puede despertar la
   * app para vaciar la cola aunque la pestaña esté cerrada. */
  void registerBackgroundSync();

  // Vaciado de arranque: aquí es donde se recuperan las fotos de una sesión
  // que se cerró sin cobertura, aunque hayan pasado horas.
  trigger();

  return () => {
    window.removeEventListener('online', online);
    window.removeEventListener('offline', offline);
    document.removeEventListener('visibilitychange', visible);
  };
}

async function registerBackgroundSync(): Promise<void> {
  try {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const registration = await navigator.serviceWorker.ready;
    const sync = (registration as ServiceWorkerRegistration & { sync?: { register(tag: string): Promise<void> } }).sync;
    await sync?.register('carretazo-cola-fotos');
  } catch { /* no está disponible: la app se vacía sola al abrirse */ }
}
