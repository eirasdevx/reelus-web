/* ------------- lo que se le puede pedir al firmador del servidor ---------- *
 *  Módulo puro: sin red, sin Supabase, sin navegador. Lo importan la Server
 *  Action que firma (`app/actions/media.ts`) y sus tests.
 *
 *  POR QUÉ VALIDAR AQUÍ SI QUIEN DECIDE ES LA RLS. Porque son dos preguntas
 *  distintas. La política del bucket responde "¿tiene derecho ESTA persona a
 *  ESTE archivo?" y eso no se toca ni se duplica: sigue siendo la única
 *  autoridad. Esto responde a otra: "¿esto que llega es siquiera una petición
 *  con sentido?".
 *
 *  Una Server Action se puede invocar con un POST a pelo, sin pasar por la
 *  interfaz, así que lo que llega no es de fiar ni en la forma ni en el tamaño.
 *  Sin este filtro, una sola llamada podría pedir diez mil rutas y convertir el
 *  firmado en un amplificador de carga contra el proyecto de Supabase — sin
 *  filtrar una sola foto, porque la RLS aguantaría, pero pagándolo igual.
 * ------------------------------------------------------------------------- */

/** Cuántas rutas se aceptan en una llamada. La tira pide 40 por página y el
 *  revelado progresivo precarga unas pocas más: 100 sobra y acota el abuso. */
export const MAX_SIGN_BATCH = 100;

/** Los extremos de la vida de una firma, en segundos. El techo son las 24 h que
 *  usa `signed-url.ts`; el suelo evita firmas que nacen muertas. Una firma es
 *  una credencial al portador, así que el techo no se sube sin pensarlo. */
export const MIN_SIGN_TTL = 60;
export const MAX_SIGN_TTL = 24 * 3600;

/* Las dos formas que existen en el bucket, y ninguna más:
 *
 *     albums/<uuid>/photos/<archivo>.(jpg|jpeg|webp)   la foto y su miniatura
 *     albums/<uuid>/cover<lo que sea>.(jpg|jpeg|webp)  la portada
 *
 * Son las mismas que interpretan `media_select_allowed` y compañía en
 * `supabase/schema.sql`. El `.jpg` sigue en la lista porque conviven con los
 * `.webp`: nada de lo ya subido se convirtió. */
const UUID = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';
const FOTO = new RegExp(`^albums/${UUID}/photos/[A-Za-z0-9._-]+\\.(jpg|jpeg|webp)$`);
const PORTADA = new RegExp(`^albums/${UUID}/cover[A-Za-z0-9._-]*\\.(jpg|jpeg|webp)$`);

/** ¿Esta cadena tiene la forma de una ruta del bucket? Que exista y que quien
 *  pregunta pueda verla son otras dos preguntas, y las responde Postgres. */
export function isMediaPath(value: unknown): value is string {
  if (typeof value !== 'string' || !value) return false;
  return FOTO.test(value) || PORTADA.test(value);
}

/** La vida pedida, acotada. Lo que no sea un número usable cae al máximo, que
 *  es lo que pide la app en condiciones normales. */
export function clampTtl(ttl: unknown): number {
  const n = Math.floor(Number(ttl));
  if (!Number.isFinite(n)) return MAX_SIGN_TTL;
  return Math.min(MAX_SIGN_TTL, Math.max(MIN_SIGN_TTL, n));
}

/**
 * Deja la petición en algo que se le pueda pasar a Storage: rutas con forma
 * válida, sin repetidos y como mucho `MAX_SIGN_BATCH`.
 *
 * Se descarta en silencio en vez de lanzar: una ruta rara entre cuarenta buenas
 * no puede dejar la tira entera sin fotos, y quien llama ya sabe tratar una
 * ruta sin firma —es lo mismo que pasa cuando la RLS dice que no—.
 */
export function sanitizeSignRequest(paths: unknown, ttl: unknown): { paths: string[]; ttl: number } {
  const list = Array.isArray(paths) ? paths : [];
  const clean: string[] = [];
  const seen = new Set<string>();

  for (const value of list) {
    if (!isMediaPath(value) || seen.has(value)) continue;
    seen.add(value);
    clean.push(value);
    if (clean.length >= MAX_SIGN_BATCH) break;
  }

  return { paths: clean, ttl: clampTtl(ttl) };
}
