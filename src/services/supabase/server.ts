import { cookies } from 'next/headers';
import { createServerClient, type SetAllCookies } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';

/* Lo que recibe `setAll`. Se nombra porque el paquete acepta dos formas de
 * declarar las cookies —la actual y la obsoleta de `get`/`set`/`remove`— y con
 * esa unión delante TypeScript no puede deducir el tipo del parámetro solo. */
type CookiesAEscribir = Parameters<SetAllCookies>[0];

/* ------------------- el cliente de Supabase del SERVIDOR ------------------ *
 *  El gemelo de `client.ts`. Aquel corre en el navegador; este corre dentro de
 *  un Server Component, una Server Action o un Route Handler.
 *
 *  POR QUÉ FUNCIONA SIN PEDIRLE NADA AL USUARIO. `createBrowserClient` de
 *  @supabase/ssr no guarda la sesión en localStorage: la guarda en COOKIES
 *  (mira `createStorageFromOptions` dentro del paquete). Así que la sesión que
 *  abre la app en el navegador viaja sola en cada petición y aquí solo hay que
 *  leerla. No hay que tocar `auth.ts` ni volver a iniciar sesión.
 *
 *  QUÉ CLAVE USA. La ANÓNIMA, la misma que el navegador, nunca la service key.
 *  Es deliberado: con la anon key más el JWT del usuario, TODA consulta que
 *  salga de aquí sigue pasando por la RLS y por las políticas del bucket. Una
 *  service key en el servidor las saltaría todas, y entonces cualquier fallo de
 *  lógica en una Server Action se convertiría en una fuga de fotos ajenas. La
 *  regla para todo lo que se añada a este archivo: si algo necesita la service
 *  key, es que está mal planteado o va en una Edge Function aparte.
 *
 *  EL `try/catch` DE `setAll`. Desde un Server Component no se pueden escribir
 *  cookies —Next ya ha empezado a enviar la respuesta— y auth-js intenta
 *  hacerlo cuando le toca refrescar el token. Tragarse ese error es lo correcto
 *  aquí: quien refresca de verdad es `src/proxy.ts`, que corre ANTES del
 *  renderizado y sí puede escribir. Sin ese proxy, esto degeneraría en sesiones
 *  que caducan sin renovarse.
 * ------------------------------------------------------------------------- */

export async function createServerSupabase(): Promise<SupabaseClient> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) {
    throw new Error(
      'Faltan NEXT_PUBLIC_SUPABASE_URL o NEXT_PUBLIC_SUPABASE_ANON_KEY en el entorno del servidor.',
    );
  }

  const store = await cookies();

  return createServerClient(url, key, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list: CookiesAEscribir) => {
        try {
          for (const { name, value, options } of list) store.set(name, value, options);
        } catch {
          /* Server Component: la respuesta ya va en camino. Refresca el proxy. */
        }
      },
    },
  });
}

/**
 * El uid de quien hace la petición, o `null` si no hay sesión.
 *
 * `getUser()` y no `getSession()`, y aquí la diferencia SÍ importa:
 * `getSession()` se cree lo que traiga la cookie, y una cookie la escribe
 * quien quiera. `getUser()` valida el JWT contra el servidor de auth. En el
 * navegador nos permitimos `getSession()` porque quien decide de verdad es
 * Postgres al aplicar la política; aquí es esta función la que decide si
 * seguimos adelante, así que tiene que preguntar.
 */
export async function currentUserId(client: SupabaseClient): Promise<string | null> {
  const { data, error } = await client.auth.getUser();
  if (error) return null;
  return data.user?.id ?? null;
}
