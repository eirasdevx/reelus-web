import { createBrowserClient } from '@supabase/ssr';

/* Las NEXT_PUBLIC_* no se leen en tiempo de ejecución: Next las incrusta en el
 * bundle al compilar. Si faltan durante el build, el sitio publicado no puede
 * funcionar por mucho que se añadan después. Por eso esto revienta el build a
 * propósito, en vez de dejar pasar un despliegue roto para todo el mundo. */
export function createClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) {
    throw new Error(
      'Faltan NEXT_PUBLIC_SUPABASE_URL o NEXT_PUBLIC_SUPABASE_ANON_KEY en el entorno de compilación. ' +
      'En local van en .env.local; al desplegar hay que declararlas en el proveedor ' +
      '(Netlify: Site configuration → Environment variables, con el ámbito Builds activado) y relanzar el build.',
    );
  }
  return createBrowserClient(url, key);
}
export const supabase = createClient();
