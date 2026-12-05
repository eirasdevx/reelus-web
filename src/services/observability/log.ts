/* ------------------- diario técnico de la aplicación ------------------ *
 *  Un sitio único al que contar "esto ha fallado", para poder diagnosticar
 *  después sin tener el móvil delante.
 *
 *  QUÉ NO ENTRA AQUÍ, NUNCA: blobs, fotografías, códigos de carrete, tokens,
 *  URL firmadas ni correos. Solo el nombre del suceso y unos pocos números o
 *  identificadores internos. `sanitize()` es la última red: recorta las cadenas
 *  y tira cualquier clave que huela a secreto, aunque quien llame se despiste.
 *
 *  No hay proveedor externo todavía y no se añade ninguna dependencia por
 *  adelantado: `setLogSink` deja enchufar uno (Sentry, Logflare, una función
 *  edge…) el día que haga falta, sin tocar los ~30 sitios que registran.
 * --------------------------------------------------------------------- */

export type TechEvent =
  | 'upload_failed'
  | 'upload_retry'
  | 'upload_conflict'
  | 'photo_queue_failed'
  | 'photo_queue_unavailable'
  | 'photo_queued'
  | 'photo_queue_drained'
  | 'signed_url_failed'
  | 'storage_cleanup_failed'
  | 'camera_ready'
  | 'camera_permission_denied'
  | 'camera_failed'
  | 'realtime_disconnected'
  | 'realtime_error'
  /* El aviso de revelado no se pudo activar en este dispositivo. Nunca lleva
   * el endpoint: identifica al navegador de una persona concreta. */
  | 'push_subscribe_failed'
  | 'quota_exceeded'
  | 'photo_processing_failed'
  | 'photo_captured'
  /* La galería local (IndexedDB) no se pudo abrir: modo privado o sin cupo. */
  | 'local_db_unavailable'
  | 'render_crash';

export type LogFields = Record<string, string | number | boolean | null | undefined>;
export type LogRecord = { at: number; event: TechEvent; fields: LogFields };

type Sink = (record: LogRecord) => void;

/** Claves que jamás se registran, aunque lleguen por descuido. */
const FORBIDDEN = /(token|secret|password|contrase|jwt|email|correo|code|codigo|código|url|href|blob|dataurl)/i;
const MAX_TEXT = 120;

/** Últimos sucesos, para poder mirarlos desde la consola sin servidor. */
const RING_SIZE = 100;
const ring: LogRecord[] = [];

let sink: Sink | null = null;

/** Enchufa un proveedor externo. Lo que ya estaba en el anillo no se reenvía. */
export function setLogSink(next: Sink | null): void {
  sink = next;
}

export function sanitize(fields: LogFields | undefined): LogFields {
  if (!fields) return {};
  const clean: LogFields = {};
  for (const [key, value] of Object.entries(fields)) {
    if (FORBIDDEN.test(key)) continue;
    if (value === null || value === undefined) continue;
    if (typeof value === 'string') {
      // Una cadena larga casi siempre es algo que no debería estar aquí.
      clean[key] = value.slice(0, MAX_TEXT);
    } else if (typeof value === 'number' || typeof value === 'boolean') {
      clean[key] = value;
    }
  }
  return clean;
}

export function logEvent(event: TechEvent, fields?: LogFields): void {
  const record: LogRecord = { at: Date.now(), event, fields: sanitize(fields) };
  ring.push(record);
  if (ring.length > RING_SIZE) ring.shift();
  if (process.env.NODE_ENV !== 'production') {
    console.warn(`[reelus] ${event}`, record.fields);
  }
  try { sink?.(record); } catch { /* un proveedor roto no puede tumbar la app */ }
}

/** Copia de los últimos sucesos. En la consola: `__revelog()`. */
export function recentEvents(): LogRecord[] {
  return ring.slice();
}

if (typeof window !== 'undefined') {
  (window as unknown as { __revelog: () => LogRecord[] }).__revelog = recentEvents;
}
