'use server';

import { createServerSupabase, currentUserId } from '@/services/supabase/server';
import { sanitizeSignRequest } from '@/services/supabase/media-paths';
import { logEvent } from '@/services/observability/log';

/* ------------------- el firmador, ahora en el servidor ------------------- *
 *  Antes cada firma salía del navegador con la anon key. No era un agujero
 *  —firmar pasa por `media_select_allowed` igual desde donde se pida— pero
 *  dejaba la emisión de credenciales al portador en el lado donde cualquiera
 *  puede abrir la consola. Aquí no se puede.
 *
 *  QUÉ NO CAMBIA, Y ES LO IMPORTANTE: se sigue usando la ANON KEY con el JWT
 *  de quien llama, nunca la service key. La decisión de "¿esta persona puede
 *  ver este archivo?" sigue siendo entera de Postgres. Si esta función usara la
 *  service key, se saltaría las políticas y sería ella quien tendría que
 *  reimplementar el revelado, la pertenencia y la regla de aportar para mirar
 *  —tres reglas duplicadas y una promesa que se rompe en cuanto discrepan—.
 *
 *  LO QUE SÍ SE GANA:
 *    · defensa en profundidad, porque un fallo futuro en una política ya no se
 *      explota con dos líneas en la consola del navegador;
 *    · el firmado EN LOTE en un solo viaje, que es lo que necesita el revelado
 *      progresivo para precargar sin que aparezca ninguna foto en blanco;
 *    · un punto único donde acotar tamaño y vida de lo que se firma.
 *
 *  AVISO DE LOS DOCS DE NEXT, y vale al pie de la letra: una Server Action es
 *  alcanzable por POST directo, no solo desde la interfaz. Por eso lo primero
 *  que se hace aquí es comprobar la sesión, y lo segundo, sanear la entrada.
 * ------------------------------------------------------------------------ */

const BUCKET = 'album-media';

/**
 * Firma un lote de rutas del bucket.
 *
 * Devuelve un objeto `ruta → URL firmada` con SOLO las que se han podido
 * firmar. Una ruta que la RLS no autoriza simplemente no aparece: quien llama
 * ya sabe tratar una foto sin firma, y así una sola ruta prohibida no tumba la
 * página entera.
 */
export async function signMediaPaths(
  paths: string[],
  ttl: number,
): Promise<Record<string, string>> {
  const { paths: clean, ttl: vida } = sanitizeSignRequest(paths, ttl);
  if (!clean.length) return {};

  const supabase = await createServerSupabase();

  // Sin sesión no se firma nada. La RLS diría lo mismo —las políticas son para
  // `authenticated`— pero cortar aquí ahorra el viaje a Storage.
  if (!(await currentUserId(supabase))) return {};

  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrls(clean, vida);
  if (error || !data) {
    logEvent('signed_url_failed', { archivos: clean.length, error: error?.message });
    return {};
  }

  const result: Record<string, string> = {};
  for (const item of data) {
    // `createSignedUrls` informa del fallo archivo a archivo.
    if (!item?.signedUrl || !item.path) continue;
    result[item.path] = item.signedUrl;
  }
  return result;
}
