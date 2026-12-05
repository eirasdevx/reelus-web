import { signMediaPaths } from '@/app/actions/media';
import { MAX_SIGN_BATCH } from './media-paths';
import { olvidarFotos, olvidarTodasLasFotos } from '@/services/cache/photo-cache';
import { signatureAlive, signatureExpiry } from './signature';
import { logEvent } from '@/services/observability/log';

/* ------------------- firmas reutilizables del bucket ------------------ *
 *  El bucket `album-media` es privado, así que cada archivo se sirve tras
 *  una URL firmada. El detalle que cuesta dinero: la firma va en la propia
 *  URL (`?token=...`) y cambia en cada llamada a createSignedUrl. Dos URL
 *  distintas del mismo archivo son dos recursos distintos para el navegador
 *  y para la CDN, así que cada firma nueva vuelve a descargar los bytes
 *  desde Supabase —y eso es Egress facturado.
 *
 *  Aquí la firma se guarda por ruta y se reutiliza mientras siga viva. Con
 *  la misma URL, la caché HTTP del navegador responde sin tocar la red, y
 *  cuando revalida lo hace contra la CDN (Cached Egress, mucho más barato).
 *
 *  Se persiste en localStorage para que sobreviva a recargas y a cambios de
 *  pantalla, que es justo cuando antes se re-descargaba todo el carrete.
 *
 *  CUÁNTO VIVE. No se cuenta con `Date.now() + ttl`, se lee del propio token
 *  (ver `signature.ts`): un móvil con la hora atrasada daba por vivas firmas
 *  que el servidor ya rechazaba, y esas fotos se quedaban rotas para siempre
 *  en ese dispositivo.
 *
 *  Los BYTES los guarda además el Service Worker indexados por ruta (ver
 *  `services/cache/photo-cache.ts`): eso es lo que evita que rotar la firma
 *  vuelva a descargar una foto que ya está en el dispositivo. Tirar una firma
 *  de aquí implica tirar también sus bytes de allí, o el archivo seguiría
 *  disponible sin firma que lo justifique.
 *
 *  AVISO DE SEGURIDAD: una URL firmada es una credencial al portador. Al
 *  alargar su vida, quien ya la tenga podrá abrir ese archivo hasta que
 *  caduque, aunque entretanto se le eche del carrete o se elimine el álbum.
 *  Por eso el TTL es de un día y no de una semana, y por eso `forgetSigned`
 *  se llama al eliminar/olvidar un carrete y `clearSignedCache` al salir.
 * --------------------------------------------------------------------- */

/* QUIÉN FIRMA. Desde la migración a sesión de servidor, las firmas ya no se
 * emiten aquí: se piden a la Server Action `signMediaPaths`, que corre en el
 * servidor con el JWT de esta misma sesión (ver `app/actions/media.ts`). Lo de
 * este archivo sigue siendo lo de siempre —guardar la URL emitida mientras siga
 * viva, para no volver a pagar el Egress—, y eso NO se mueve al servidor: la
 * caché es por dispositivo, y la firma solo vale para quien ya la tenía. */

/** Vida de las firmas. Antes eran 900 s (fotos) y 3600 s (portadas): tan
 *  cortas que ni una sesión normal las aprovechaba. */
export const PHOTO_TTL = 24 * 3600;
export const COVER_TTL = 24 * 3600;

const KEY = 'carretazo:firmas:v1';
/* Cada foto ocupa hasta dos entradas (la grande y su miniatura), así que 800
 * se llenaban con 400 fotos: a partir de ahí se tiraban firmas todavía vivas y
 * había que volver a firmarlas en la visita siguiente. Con 2000 caben unos
 * cuantos carretes largos y sigue siendo menos de un mega en localStorage. */
const MAX_ENTRIES = 2000;

type Signature = { url: string; until: number };

let cache: Map<string, Signature> | null = null;

function store(): Storage | null {
  // En SSR no hay window; en modo incógnito estricto, tocar localStorage lanza.
  try { return typeof window === 'undefined' ? null : window.localStorage; } catch { return null; }
}

function load(): Map<string, Signature> {
  if (cache) return cache;
  cache = new Map();
  const raw = store()?.getItem(KEY);
  if (raw) {
    try {
      const saved = JSON.parse(raw) as Record<string, Signature>;
      const now = Date.now();
      for (const [path, sig] of Object.entries(saved)) {
        if (sig && typeof sig.url === 'string' && typeof sig.until === 'number' && signatureAlive(sig.until, now)) {
          cache.set(path, sig);
        }
      }
    } catch { /* formato viejo o corrupto: se empieza de cero, no pasa nada */ }
  }
  return cache;
}

function persist(): void {
  const disk = store();
  if (!disk || !cache) return;
  // Al pasarse del tope se tiran las que antes caducan: son las que menos
  // recorrido les queda.
  if (cache.size > MAX_ENTRIES) {
    cache = new Map([...cache.entries()].sort((a, b) => b[1].until - a[1].until).slice(0, MAX_ENTRIES));
  }
  try { disk.setItem(KEY, JSON.stringify(Object.fromEntries(cache))); }
  catch { /* cuota llena: se sigue funcionando solo con la copia en memoria */ }
}

function alive(path: string): string | null {
  const map = load();
  const sig = map.get(path);
  if (!sig) return null;
  if (!signatureAlive(sig.until, Date.now())) { map.delete(path); return null; }
  return sig.url;
}

function remember(path: string, url: string, ttl: number): void {
  load().set(path, { url, until: signatureExpiry(url, ttl, Date.now()) });
}

/** Una firma para `path`, de la caché si sigue viva. `null` si no se puede firmar. */
export async function signedUrl(path: string | null, ttl = PHOTO_TTL): Promise<string | null> {
  if (!path) return null;
  const cached = alive(path);
  if (cached) return cached;

  const firmadas = await signMediaPaths([path], ttl);
  const url = firmadas[path];
  if (!url) {
    logEvent('signed_url_failed', { archivos: 1 });
    return null;
  }
  remember(path, url, ttl);
  persist();
  return url;
}

/**
 * Firmas para varias rutas de golpe. Lo importante no es solo la caché: las
 * que faltan se piden en UNA sola llamada en vez de una por archivo, que era
 * lo que hacía la tira de 30 fotos al abrirse.
 */
export async function signedUrls(paths: string[], ttl = PHOTO_TTL): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  const missing: string[] = [];

  for (const path of paths) {
    if (!path) continue;
    const cached = alive(path);
    if (cached) result[path] = cached;
    else if (!missing.includes(path)) missing.push(path);
  }
  if (!missing.length) return result;

  /* El firmador acota cuántas rutas admite de una vez (MAX_SIGN_BATCH), así que
   * lo que pase de ahí va en tandas. Sin esto, una petición grande —la tira
   * entera con sus miniaturas— se firmaría a medias y en silencio: las de más
   * se quedarían fuera y esas fotos aparecerían rotas. */
  for (let i = 0; i < missing.length; i += MAX_SIGN_BATCH) {
    const tanda = missing.slice(i, i + MAX_SIGN_BATCH);
    const firmadas = await signMediaPaths(tanda, ttl);
    const emitidas = Object.keys(firmadas).length;
    // Una ruta sin permiso no tumba las demás: se firma lo que se puede.
    if (emitidas < tanda.length) {
      logEvent('signed_url_failed', { archivos: tanda.length - emitidas });
    }
    for (const [path, url] of Object.entries(firmadas)) {
      result[path] = url;
      remember(path, url, ttl);
    }
  }
  persist();
  return result;
}

/** Tira las firmas de una ruta o de todo un prefijo (`albums/<id>/`), y con
 *  ellas los bytes que el Service Worker tuviera guardados de esas rutas. */
export function forgetSigned(prefix: string): void {
  const map = load();
  for (const path of [...map.keys()]) {
    if (path === prefix || path.startsWith(prefix)) map.delete(path);
  }
  persist();
  olvidarFotos(prefix);
}

/** Al cerrar sesión no se deja atrás ninguna credencial al portador —ni
 *  ninguna foto— en el dispositivo. */
export function clearSignedCache(): void {
  cache = new Map();
  try { store()?.removeItem(KEY); } catch { /* sin almacenamiento no hay nada que limpiar */ }
  olvidarTodasLasFotos();
}
