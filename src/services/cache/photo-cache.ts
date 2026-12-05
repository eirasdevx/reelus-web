/* ------------------- caché de bytes de las fotos --------------------- *
 *  Las fotos del bucket son inmutables: el nombre lleva un uuid y el archivo
 *  no se sobrescribe nunca. Pero se sirven tras una URL firmada, y la firma
 *  va DENTRO de la URL: cuando caduca y se pide otra, el navegador ve una URL
 *  distinta, no encuentra nada en su caché y vuelve a descargar los bytes.
 *  Egress otra vez, por la misma foto que ya estaba en el dispositivo.
 *
 *  El Service Worker guarda esos bytes indexados por RUTA del archivo, sin el
 *  token. Así la firma puede rotar todas las veces que quiera: la foto se baja
 *  una vez por dispositivo y ya.
 *
 *  Aquí solo vive el lado de la app: avisar al Service Worker de qué tiene que
 *  olvidar. La caché es local, igual que la del navegador, así que se limpia
 *  cuando se cierra la sesión o cuando un carrete deja de estar disponible.
 * -------------------------------------------------------------------- */

/** Cauce único hacia el Service Worker; si no hay ninguno, no pasa nada. */
async function avisar(mensaje: Record<string, unknown>): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    // `controller` y no `ready`: si no hay SW controlando esta página tampoco
    // hay nada cacheado que borrar, y esperar a `ready` colgaría en dev, donde
    // el registro está desactivado a propósito.
    navigator.serviceWorker.controller?.postMessage(mensaje);
  } catch { /* sin SW no hay caché que limpiar */ }
}

/** Olvida los bytes guardados de un archivo o de todo un prefijo (`albums/<id>/`). */
export function olvidarFotos(prefijo: string): void {
  void avisar({ tipo: 'olvidar-fotos', prefijo });
}

/** Al cerrar sesión no se deja ninguna foto ajena en el dispositivo. */
export function olvidarTodasLasFotos(): void {
  void avisar({ tipo: 'vaciar-fotos' });
}
