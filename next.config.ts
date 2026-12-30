import type { NextConfig } from "next";

/* El origen de Supabase entra en la CSP: es el único sitio externo con el que
 * habla la app (API, almacenamiento, Realtime por WebSocket y las funciones).
 * Se lee en tiempo de compilación, que es cuando Next fija estas cabeceras. */
const SUPABASE_ORIGIN = (() => {
  try {
    return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').origin;
  } catch {
    // Sin la variable no hay build que valga (lo revienta `client.ts`), pero
    // que no sea aquí donde falle con un error incomprensible.
    return '';
  }
})();
const SUPABASE_WS = SUPABASE_ORIGIN.replace(/^https:/, 'wss:');

/* React usa eval() en `next dev` para reconstruir las trazas de error. En producción no lo usa
 * nunca, así que la web publicada no lo permite. */
const DEV_EVAL = process.env.NODE_ENV === 'development' ? " 'unsafe-eval'" : '';

/**
 * Política de contenido.
 *
 * `script-src` lleva 'unsafe-inline' a propósito y conviene saber por qué: el
 * App Router de Next inyecta scripts en línea para hidratar, y quitarlos exige
 * nonces por middleware, lo que obliga a renderizar en cada petición y tira por
 * tierra que la página sea estática. El resto de directivas sí van cerradas, que
 * es lo que impide sacar datos a un tercero si algún día se cuela algo.
 */
const CSP = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  `script-src 'self' 'unsafe-inline'${DEV_EVAL}`,
  "style-src 'self' 'unsafe-inline'",
  // data: para las muestras de película reveladas en canvas; blob: para la foto
  // que se descarga desde el visor.
  `img-src 'self' data: blob: ${SUPABASE_ORIGIN}`.trim(),
  `connect-src 'self' ${SUPABASE_ORIGIN} ${SUPABASE_WS}`.trim(),
  "worker-src 'self'",
  "manifest-src 'self'",
  "media-src 'self' blob:",
  'upgrade-insecure-requests',
].join('; ');

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      {
        // Cabeceras de seguridad para toda la app.
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Content-Security-Policy', value: CSP },
          // La cámara es la razón de ser de la app; lo demás no hace falta y
          // se cierra para que ningún iframe ni script pueda pedirlo.
          {
            key: 'Permissions-Policy',
            value: 'camera=(self), microphone=(), geolocation=(), payment=(), usb=(), magnetometer=(), gyroscope=(), interest-cohort=()',
          },
          // Un año, y que valga también para los subdominios.
          { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
        ],
      },
      {
        // Iconos de la PWA: cambian con el deploy, no entre visitas. Sin esta
        // cabecera se vuelven a pedir cada vez que se abre la app.
        source: '/icons/:path*',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=604800, stale-while-revalidate=86400' }],
      },
      {
        // El Service Worker NUNCA debe cachearse: si el navegador sirve un
        // sw.js viejo desde la caché HTTP, los usuarios se quedan clavados en
        // una versión antigua de la app y `activate` nunca limpia nada.
        source: '/sw.js',
        headers: [
          { key: 'Content-Type', value: 'application/javascript; charset=utf-8' },
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
          { key: 'Service-Worker-Allowed', value: '/' },
        ],
      },
    ];
  },
};

export default nextConfig;
