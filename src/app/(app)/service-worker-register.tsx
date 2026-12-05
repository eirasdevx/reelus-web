'use client';

import { useEffect } from 'react';

/**
 * Registra el Service Worker.
 *
 * En el App Router no hay un `index.html` donde meter un <script>: el registro
 * va en un Client Component montado desde el layout raíz. Se renderiza `null`,
 * solo existe por el efecto.
 */
export default function ServiceWorkerRegister() {
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;

    // En `next dev` los assets no llevan hash y cambian en cada recarga, así que
    // un SW cacheando por delante da falsos negativos al depurar.
    if (process.env.NODE_ENV !== 'production') return;

    // Esperar a `load` deja el ancho de banda libre para la carga inicial.
    const register = async () => {
      try {
        const registration = await navigator.serviceWorker.register('/sw.js', {
          scope: '/',
          // Comprueba siempre el /sw.js del servidor, sin pasar por la caché HTTP.
          updateViaCache: 'none',
        });

        // Buscar una versión nueva cada vez que el usuario vuelve a la app.
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') registration.update();
        });
      } catch (error) {
        console.error('[SW] Registro fallido:', error);
      }
    };

    if (document.readyState === 'complete') {
      register();
    } else {
      window.addEventListener('load', register, { once: true });
      return () => window.removeEventListener('load', register);
    }
  }, []);

  return null;
}
