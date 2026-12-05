import { supabase } from '@/services/supabase/client';
import { logEvent } from '@/services/observability/log';

/** Lo que llega en cada aviso de postgres_changes, quedándonos con lo útil. */
export type AlbumEvent = {
  table: 'albums' | 'album_members' | 'photos';
  eventType: string;
  /** La fila nueva (INSERT / UPDATE). */
  row: Record<string, unknown> | null;
  /** La fila vieja (DELETE / UPDATE). Con la identidad de réplica por defecto
   *  solo trae la clave primaria, que es justo lo que hace falta para borrar. */
  old: Record<string, unknown> | null;
};

/**
 * Ventana de agrupación de avisos.
 *
 * Cada disparo de cualquier persona del carrete emite un evento a todos los
 * conectados. Con la ventana, una ráfaga de diez disparos simultáneos se
 * resuelve en una sola pasada: se pierde medio segundo de inmediatez y se
 * ahorra el resto.
 */
const BURST = 700;

/**
 * Escucha los cambios del carrete abierto.
 *
 * `apply` recibe los avisos agrupados de la ráfaga. Quien llama los aplica UNO
 * A UNO sobre el carrete que ya tiene en memoria: bajar la ficha entera por
 * cada foto que sube cualquiera era, con diez personas disparando, la fuente
 * de tráfico que más crecía con el número de usuarios.
 */
export function subscribeToAlbum(albumId: string, apply: (events: AlbumEvent[]) => void) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  let buffer: AlbumEvent[] = [];

  const hidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';

  const flush = () => {
    const events = buffer;
    buffer = [];
    if (events.length) apply(events);
  };

  const run = () => {
    timer = null;
    if (stopped) return;
    // Con la pestaña en segundo plano nadie está mirando la ficha: aplicar los
    // cambios ahora solo gastaría datos. Se acumulan y se resuelven al volver.
    if (hidden()) return;
    flush();
  };

  const collect = (table: AlbumEvent['table']) => (payload: { eventType?: string; new?: unknown; old?: unknown }) => {
    if (stopped) return;
    const asRow = (v: unknown) => (v && typeof v === 'object' ? v as Record<string, unknown> : null);
    buffer.push({ table, eventType: payload.eventType ?? 'UNKNOWN', row: asRow(payload.new), old: asRow(payload.old) });
    if (!timer) timer = setTimeout(run, BURST);
  };

  const onVisible = () => {
    if (stopped || hidden() || !buffer.length || timer) return;
    flush();
  };
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible);

  const channel = supabase.channel(`album:${albumId}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'albums', filter: `id=eq.${albumId}` }, collect('albums'))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'album_members', filter: `album_id=eq.${albumId}` }, collect('album_members'))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'photos', filter: `album_id=eq.${albumId}` }, collect('photos'))
    .subscribe((status) => {
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') logEvent('realtime_error', { status });
      if (status === 'CLOSED' && !stopped) logEvent('realtime_disconnected', {});
    });

  return () => {
    stopped = true;
    buffer = [];
    if (timer) clearTimeout(timer);
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible);
    void supabase.removeChannel(channel);
  };
}
