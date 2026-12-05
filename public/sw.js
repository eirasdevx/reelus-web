/// <reference lib="webworker" />

/**
 * Service Worker de ReelUs.
 *
 * Estrategia por tipo de petición (no hay una sola estrategia buena para todo):
 *
 *   - Navegaciones (HTML)   -> Network First + fallback a /offline.html
 *   - /_next/static/*       -> Cache First (los nombres llevan hash, son inmutables)
 *   - Imágenes, CSS, JS     -> Stale While Revalidate (rápido y se refresca solo)
 *   - Todo lo demás same-origin -> Network First
 *   - Fotos del bucket      -> Cache First POR RUTA, ignorando la firma (ver abajo)
 *   - Resto de Supabase / cross-origin / POST -> NO se tocan (passthrough)
 *
 * IMPORTANTE: al cambiar este archivo, sube VERSION. Eso invalida las cachés
 * viejas en el evento `activate`.
 */

const VERSION = 'v9';
const STATIC_CACHE = `carretazo-static-${VERSION}`;
const RUNTIME_CACHE = `carretazo-runtime-${VERSION}`;

/* ------------------------------------------------------------------ *
 *  CACHÉ DE FOTOS — la que de verdad ahorra Egress
 *
 *  El bucket es privado, así que cada foto se sirve tras una URL firmada y la
 *  firma va DENTRO de la URL (`?token=...`). Cuando caduca y se pide otra, el
 *  navegador ve una URL distinta: no encuentra nada en su caché y vuelve a
 *  descargar los mismos bytes. Una foto que ya estaba en el móvil se pagaba
 *  otra vez cada vez que rotaba la firma.
 *
 *  Aquí se guardan los bytes indexados por la RUTA del archivo, sin el token.
 *  Los archivos son inmutables —el nombre lleva un uuid y no se sobrescriben
 *  nunca—, así que servir de caché no puede dar una foto desactualizada.
 *
 *  Esta caché NO lleva versión en el nombre: sobrevive a los despliegues a
 *  propósito (tirarla costaría volver a bajar los carretes de todo el mundo),
 *  y por eso hay que excluirla de la limpieza de `activate`. Se vacía cuando la
 *  app lo pide: al cerrar sesión y al eliminar u olvidar un carrete.
 * ------------------------------------------------------------------ */
const PHOTO_CACHE = 'carretazo-fotos-v1';
const BUCKET = 'album-media';
/** Tope de archivos guardados. Al pasarse se tiran los más antiguos. */
const PHOTO_CACHE_MAX = 900;

const OFFLINE_URL = '/offline.html';

/** Archivos que se guardan durante la instalación, antes de estar offline. */
const PRECACHE_URLS = [
  OFFLINE_URL,
  '/icons/icon-192.png',
  '/icons/icon-512.png',
];

/* ------------------------------------------------------------------ *
 *  INSTALL — precachear el mínimo imprescindible
 * ------------------------------------------------------------------ */
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(STATIC_CACHE);
      // `reload` evita que el propio precache se llene desde la caché HTTP vieja.
      await cache.addAll(
        PRECACHE_URLS.map((url) => new Request(url, { cache: 'reload' }))
      );
      // Activar este SW sin esperar a que se cierren las pestañas antiguas.
      await self.skipWaiting();
    })()
  );
});

/* ------------------------------------------------------------------ *
 *  ACTIVATE — limpiar cachés de versiones anteriores
 * ------------------------------------------------------------------ */
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      // Navigation Preload: el navegador lanza la petición de red en paralelo
      // al arranque del SW, así el Network First no paga el coste de arranque.
      if (self.registration.navigationPreload) {
        await self.registration.navigationPreload.enable();
      }

      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) =>
            (key.startsWith('carretazo-') || key.startsWith('revelapp-')) &&
            key !== STATIC_CACHE &&
            key !== RUNTIME_CACHE &&
            // Las fotos no se tiran con el deploy: volver a bajarlas sería
            // exactamente el gasto que esta caché existe para evitar.
            key !== PHOTO_CACHE)
          .map((key) => caches.delete(key))
      );

      // Tomar control de las pestañas ya abiertas sin recargarlas.
      await (/** @type {ServiceWorkerGlobalScope} */ (/** @type {unknown} */ (self))).clients.claim();
    })()
  );
});

/* ------------------------------------------------------------------ *
 *  Helpers de estrategia
 * ------------------------------------------------------------------ */

/** Solo cacheamos respuestas propias y correctas (nada de errores ni opacas). */
function isCacheable(response) {
  return Boolean(response) && response.status === 200 && response.type === 'basic';
}

/** Cache First: sirve de caché; si no está, red y guarda. Para assets inmutables. */
async function cacheFirst(request, cacheName) {
  const cached = await caches.match(request);
  if (cached) return cached;

  const response = await fetch(request);
  if (isCacheable(response)) {
    const cache = await caches.open(cacheName);
    // clone() porque el body de una Response solo se puede leer una vez.
    cache.put(request, response.clone());
  }
  return response;
}

/** Stale While Revalidate: responde ya con lo cacheado y actualiza por detrás. */
async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);

  const network = fetch(request)
    .then((response) => {
      if (isCacheable(response)) cache.put(request, response.clone());
      return response;
    })
    .catch(() => undefined);

  // Si hay copia en caché se devuelve al instante; si no, se espera a la red.
  return cached || (await network) || Response.error();
}

/** Network First: intenta red, guarda copia, y si falla tira de caché. */
async function networkFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    const response = await fetch(request);
    if (isCacheable(response)) cache.put(request, response.clone());
    return response;
  } catch (error) {
    const cached = await cache.match(request);
    if (cached) return cached;
    throw error;
  }
}

/** Navegaciones: red (con preload) y, sin conexión, la página offline. */
async function handleNavigation(event) {
  try {
    const preloaded = await event.preloadResponse;
    if (preloaded) return preloaded;
    return await fetch(event.request);
  } catch (error) {
    // Sin red: no servimos HTML cacheado (quedaría un app shell obsoleto tras
    // cada deploy), servimos una página offline explícita.
    const cached = await caches.match(OFFLINE_URL);
    return cached || Response.error();
  }
}

/* ------------------------------------------------------------------ *
 *  Fotos del bucket
 * ------------------------------------------------------------------ */

/**
 * ¿Es una URL firmada de un archivo INMUTABLE de nuestro bucket?
 *
 * Solo entran las fotos, sus miniaturas y las portadas versionadas
 * (`cover-<ts>.webp`). Las portadas antiguas se llaman `cover.jpg` a secas y su
 * contenido sí puede cambiar bajo el mismo nombre: esas no se cachean nunca,
 * o un cambio de portada no se vería jamás.
 *
 * Las extensiones aceptadas son `.webp` (lo que graba la app desde la
 * migración) y `.jpg` / `.jpeg` (lo de antes, y lo que se sigue grabando donde
 * el navegador no sabe codificar WebP). Si esta lista se quedara corta, las
 * fotos nuevas dejarían de cachearse y se volverían a descargar en cada visita:
 * exactamente el gasto que esta caché existe para evitar.
 */
const EXT = '(?:jpe?g|webp)';
const RUTA_FOTO = new RegExp(`^albums/[^/]+/photos/[^/]+\\.${EXT}$`);
const RUTA_PORTADA = new RegExp(`^albums/[^/]+/cover-\\d+\\.${EXT}$`);

function esArchivoInmutable(url) {
  const marca = `/object/sign/${BUCKET}/`;
  const corte = url.pathname.indexOf(marca);
  if (corte === -1) return false;
  const ruta = url.pathname.slice(corte + marca.length);
  return RUTA_FOTO.test(ruta) || RUTA_PORTADA.test(ruta);
}

/** La clave de caché: la ruta del archivo sin el token de la firma. */
function claveDeFoto(url) {
  return new Request(`${url.origin}${url.pathname}`, { method: 'GET' });
}

/** Al pasar del tope se tiran las entradas más viejas (keys() va por orden de inserción). */
async function podarFotos(cache) {
  const keys = await cache.keys();
  if (keys.length <= PHOTO_CACHE_MAX) return;
  await Promise.all(keys.slice(0, keys.length - PHOTO_CACHE_MAX).map((key) => cache.delete(key)));
}

/**
 * Cache First por ruta: la firma puede rotar cuanto quiera.
 *
 * La descarga se relanza en modo `cors` en vez de reenviar la petición del
 * <img>, que va en `no-cors`: una respuesta opaca no deja leer el estado, y
 * guardar a ciegas metería en la caché el 400 de una firma caducada. Supabase
 * responde con `Access-Control-Allow-Origin`, así que el modo cors funciona; si
 * algún día no lo hiciera, se cae a la petición original sin cachear nada.
 */
async function fotoCacheFirst(request) {
  const url = new URL(request.url);
  const clave = claveDeFoto(url);
  const cache = await caches.open(PHOTO_CACHE);

  const cached = await cache.match(clave);
  if (cached) return cached;

  let response;
  try {
    response = await fetch(url.href, { mode: 'cors', credentials: 'omit' });
  } catch (error) {
    // Sin CORS o sin red: que la petición siga su camino como si no
    // estuviéramos aquí. Una foto no vista es mejor que una foto rota.
    return fetch(request);
  }

  /* Guardar va en su propio try, y el motivo cuesta dinero: `cache.put` lanza
   * QuotaExceededError cuando el dispositivo se queda sin sitio, y compartiendo
   * el try con el fetch ese fallo acababa en el `return fetch(request)` de
   * arriba —la MISMA foto descargada dos veces, justo cuando la caché ya no
   * puede evitar la siguiente—. La respuesta ya está en la mano: no poder
   * guardarla no es motivo para volver a pedirla. */
  if (response.status === 200) {
    try {
      await cache.put(clave, response.clone());
      await podarFotos(cache);
    } catch (error) {
      // Sin sitio para guardarla: se sirve igual, y la próxima vez se pagará.
    }
  }
  return response;
}

/* ------------------------------------------------------------------ *
 *  FETCH — enrutado
 * ------------------------------------------------------------------ */
self.addEventListener('fetch', (event) => {
  const { request } = event;

  // 1. Solo GET. Las subidas de fotos y el login (POST) nunca se interceptan.
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // 2. Peticiones con Range (vídeo/audio parcial): la Cache API no maneja 206.
  if (request.headers.has('range')) return;

  // 3. Fotos del bucket: se guardan por ruta, sin el token de la firma.
  if (esArchivoInmutable(url)) {
    event.respondWith(fotoCacheFirst(request));
    return;
  }

  // 4. Resto de cross-origin (API de Supabase, Realtime, auth): passthrough.
  //    Al no llamar a respondWith(), lo gestiona el navegador como siempre.
  if (url.origin !== self.location.origin) return;

  // 5. Rutas de API y payloads RSC de Next: siempre frescos, nunca cacheados.
  //    Next marca las peticiones RSC con el query `_rsc` y con la cabecera `RSC`.
  if (
    url.pathname.startsWith('/api/') ||
    url.searchParams.has('_rsc') ||
    request.headers.get('RSC') === '1'
  ) {
    return;
  }

  // 6. Navegación a una página.
  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(event));
    return;
  }

  // 7. Build de Next e iconos: nombres con hash o estables -> Cache First.
  if (url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/icons/')) {
    event.respondWith(cacheFirst(request, STATIC_CACHE));
    return;
  }

  // 8. Assets que toleran una versión ligeramente vieja durante un instante.
  if (['image', 'style', 'script', 'font'].includes(request.destination)) {
    event.respondWith(staleWhileRevalidate(request, RUNTIME_CACHE));
    return;
  }

  // 9. Resto de peticiones same-origin.
  event.respondWith(networkFirst(request, RUNTIME_CACHE));
});

/* ------------------------------------------------------------------ *
 *  BACKGROUND SYNC — una ayuda, nunca el plan principal
 *
 *  La recuperación de fotos pendientes la hace la propia app al abrirse y
 *  cuando vuelve la conexión (ver `features/photos/photo-sync.ts`), porque esta
 *  API no existe en iOS, que es donde más falta hace. Aquí solo se despierta a
 *  las pestañas que sigan vivas: subir desde el Service Worker exigiría
 *  duplicar aquí la sesión de Supabase y las reglas del carrete, y eso sí sería
 *  otra fuente de verdad que mantener.
 * ------------------------------------------------------------------ */
self.addEventListener('sync', (event) => {
  if (event.tag !== 'carretazo-cola-fotos') return;
  event.waitUntil((async () => {
    const clientes = await self.clients.matchAll({ includeUncontrolled: true, type: 'window' });
    for (const cliente of clientes) cliente.postMessage({ tipo: 'vaciar-cola' });
  })());
});

/* ------------------------------------------------------------------ *
 *  Mensajes desde la página
 *
 *  Las fotos guardadas son archivos privados de otra gente: se van del
 *  dispositivo cuando la app dice que ya no hay derecho a verlas —al cerrar
 *  sesión, y al eliminar u olvidar un carrete—.
 * ------------------------------------------------------------------ */
self.addEventListener('message', (event) => {
  const datos = event.data;

  if (datos === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }

  if (datos?.tipo === 'vaciar-fotos') {
    event.waitUntil(caches.delete(PHOTO_CACHE));
    return;
  }

  if (datos?.tipo === 'olvidar-fotos' && typeof datos.prefijo === 'string') {
    // El prefijo viene en coordenadas del bucket (`albums/<id>/`), y las claves
    // guardadas son URL completas: se busca dentro de la ruta del bucket.
    const aguja = `/${BUCKET}/${datos.prefijo}`;
    event.waitUntil((async () => {
      const cache = await caches.open(PHOTO_CACHE);
      const keys = await cache.keys();
      await Promise.all(
        keys.filter((key) => key.url.includes(aguja)).map((key) => cache.delete(key))
      );
    })());
  }
});

/* ------------------------------------------------------------------ *
 *  AVISO DE REVELADO
 *
 *  Lo manda la Edge Function `avisar-revelados` cuando un carrete cumple su
 *  fecha (ver `supabase/011_notificaciones_push.sql`). Es el ÚNICO push que
 *  emite la app: no hay aviso por cada disparo ajeno, y desde la 010 tampoco
 *  habría nada que enseñar antes del revelado.
 *
 *  HAY QUE ENSEÑAR UNA NOTIFICACIÓN SIEMPRE. La suscripción se pide con
 *  `userVisibleOnly: true`, que es un compromiso: si llega un push y no se
 *  llama a `showNotification`, el navegador enseña su propio aviso genérico
 *  ("Este sitio se ha actualizado en segundo plano") y, si se repite, retira
 *  el permiso. Por eso el payload roto no se descarta: se pinta el texto de
 *  reserva.
 * ------------------------------------------------------------------ */
self.addEventListener('push', (event) => {
  event.waitUntil((async () => {
    let datos = {};
    // Un payload que no sea el nuestro no puede tumbar el aviso: se cae al
    // texto de reserva y la persona entra igual a mirar.
    try { datos = event.data ? event.data.json() : {}; } catch (error) { datos = {}; }

    const titulo = typeof datos.titulo === 'string' && datos.titulo ? datos.titulo : 'ReelUs';
    const cuerpo = typeof datos.cuerpo === 'string' && datos.cuerpo
      ? datos.cuerpo
      : 'Uno de tus carretes ya se puede revelar.';
    const albumId = typeof datos.albumId === 'string' ? datos.albumId : null;
    /* La URL se reconstruye aquí en vez de confiar en la que venga: es lo único
     * del payload que se llega a NAVEGAR, y así no hay forma de que un aviso
     * mal formado —o de otro emisor con nuestra clave— mande a nadie fuera. */
    const url = albumId ? `/?album=${encodeURIComponent(albumId)}` : '/';

    await self.registration.showNotification(titulo, {
      body: cuerpo,
      icon: '/icons/icon-192.png',
      /* Sin `badge`: Android lo pinta como silueta monocroma de 96×96 y
       * cualquiera de nuestros iconos, que son a color y con fondo, saldría
       * como una mancha. Sin él se usa el del navegador, que se entiende
       * mejor. Un icono monocromo propio lo arreglaría. */
      tag: albumId ? `revelado-${albumId}` : 'carretazo',
      data: { url },
      vibrate: [80, 40, 80],
    });
  })());
});

/**
 * Al tocar el aviso se abre EL CARRETE del que habla.
 *
 * Si la app ya está abierta se le da el foco y se le pasa el id por mensaje:
 * la app navega con estado de React, así que cambiar la URL a mano no la
 * movería de pantalla y recargar tiraría la cola de fotos pendientes. Solo si
 * no hay ninguna ventana viva se abre una nueva con la URL.
 */
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = event.notification.data?.url || '/';
  const albumId = new URL(url, self.location.origin).searchParams.get('album');

  event.waitUntil((async () => {
    const clientes = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const cliente of clientes) {
      if (new URL(cliente.url).origin !== self.location.origin) continue;
      // `focus()` puede fallar si el sistema no lo permite: entonces se sigue
      // adelante y se abre una ventana, que es mejor que no hacer nada.
      try {
        await cliente.focus();
        if (albumId) cliente.postMessage({ tipo: 'abrir-carrete', albumId });
        return;
      } catch (error) { /* se intenta con una ventana nueva */ }
    }
    await self.clients.openWindow(url);
  })());
});
