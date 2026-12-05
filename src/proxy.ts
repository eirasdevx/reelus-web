import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient, type SetAllCookies } from '@supabase/ssr';

/* ---------------------------- EL PROXY ---------------------------------- *
 *  OJO CON EL NOMBRE DEL ARCHIVO. Desde Next 16 esto ya no se llama
 *  `middleware.ts` sino `proxy.ts`, y la función exportada `proxy` en vez de
 *  `middleware` (node_modules/next/dist/docs/01-app/01-getting-started/16-proxy.md).
 *  Solo se admite uno por proyecto y va al mismo nivel que `app/`, o sea aquí.
 *
 *  PARA QUÉ SIRVE. Para una sola cosa: refrescar el token de la sesión antes de
 *  que se renderice nada. Los tokens de Supabase caducan en una hora; el
 *  navegador renueva el suyo solo, pero el SERVIDOR solo puede hacerlo aquí,
 *  que es el único punto donde se pueden escribir cookies antes de la respuesta.
 *  Sin esto, una Server Action se encontraría tarde o temprano con un token
 *  muerto y el usuario vería fallos aleatorios de permisos.
 *
 *  LO QUE NO HACE, Y NO DEBE HACER. No decide quién entra a dónde. Los propios
 *  docs de Next lo dicen: el proxy sirve para comprobaciones optimistas, no
 *  para la autorización. Quien manda aquí es la RLS de Postgres, y quien la
 *  invoca es la Server Action correspondiente.
 *
 *  EL BAILE DE LAS COOKIES. Cuando auth-js renueva el token hay que escribir la
 *  cookie DOS veces: en la petición —para que lo que se renderice después vea ya
 *  la sesión nueva— y en la respuesta, para que el navegador se la quede. De ahí
 *  que `setAll` rehaga la respuesta. Hacerlo a medias es la causa clásica de
 *  "me cierra la sesión sola".
 *
 *  COSTE. `getUser()` es una llamada de red al servidor de auth por cada
 *  petición que pase por aquí, así que el `matcher` de abajo importa tanto como
 *  el código: todo lo que no sea una navegación de verdad se queda fuera.
 * ------------------------------------------------------------------------ */

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  // Sin configuración no hay sesión que refrescar. El build ya revienta por su
  // cuenta en `client.ts`; aquí solo se deja pasar la petición.
  if (!url || !key) return response;

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list: Parameters<SetAllCookies>[0]) => {
        for (const { name, value } of list) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of list) response.cookies.set(name, value, options);
      },
    },
  });

  // Esta llamada es el refresco. No se usa el resultado a propósito: si el
  // token estaba a punto de caducar, auth-js lo renueva y `setAll` deja las
  // cookies nuevas en la respuesta.
  await supabase.auth.getUser();

  return response;
}

export const config = {
  /* Solo las páginas de la PWA. Las Server Actions se envían por POST a la
   * página desde la que se llaman (/app o /login), así que también pasan por
   * aquí. La presentación ("/"), el Service Worker, los iconos, el manifest y
   * los estáticos quedan fuera: ni llevan sesión ni deben pagar una llamada al
   * servidor de auth por petición. */
  matcher: ['/app/:path*', '/login/:path*'],
};
