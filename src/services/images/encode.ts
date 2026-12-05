/* ----------------------- salida de imagen: WebP ----------------------- *
 *  Todo lo que sale de un canvas pasa por aquí, y sale como Blob.
 *
 *  POR QUÉ BLOB Y NO `toDataURL`
 *  Una data URL es la misma imagen en base64: un tercio más de bytes, y en
 *  forma de cadena JavaScript que hay que mantener entera en memoria mientras
 *  se sube, se guarda en la cola y se pinta. Una foto de 300 KB se convertía en
 *  una cadena de 400 000 caracteres, y en un móvil justo de memoria eso es lo
 *  que acaba matando la pestaña. `toBlob` entrega los bytes directamente: se
 *  suben tal cual, se guardan tal cual en IndexedDB y se pintan con un object
 *  URL de coste cero.
 *
 *  POR QUÉ WEBP
 *  A calidad visualmente equivalente pesa entre un 25 % y un 35 % menos que
 *  JPEG. Cada byte ahorrado se ahorra dos veces: al subir (Storage) y en cada
 *  descarga posterior (Egress). El soporte se comprueba de verdad —hay
 *  navegadores que aceptan `toBlob('image/webp')` y devuelven un PNG—, y si no
 *  está se cae a JPEG sin que nadie tenga que enterarse. Las fotos antiguas en
 *  JPEG siguen funcionando: el formato viaja en la extensión del archivo.
 * --------------------------------------------------------------------- */

export type ImageFormat = { mime: 'image/webp' | 'image/jpeg'; ext: 'webp' | 'jpg' };

export const WEBP: ImageFormat = { mime: 'image/webp', ext: 'webp' };
export const JPEG: ImageFormat = { mime: 'image/jpeg', ext: 'jpg' };

export type EncodedImage = { blob: Blob; ext: 'webp' | 'jpg'; mime: string };

/** Extensiones que la app sabe leer. Las fotos viejas son todas `jpg`. */
export const SUPPORTED_EXTENSIONS = ['jpg', 'jpeg', 'webp'] as const;

let webpSupport: Promise<boolean> | null = null;

/**
 * ¿Sabe este navegador codificar WebP desde un canvas?
 *
 * No basta con preguntar: Safari 13 y algunos WebView aceptan el MIME y
 * devuelven un PNG disfrazado. Se codifica un canvas de 1×1 y se mira el tipo
 * REAL del blob resultante. Se pregunta una vez por sesión.
 */
export function supportsWebP(): Promise<boolean> {
  if (webpSupport) return webpSupport;
  webpSupport = (async () => {
    try {
      if (typeof document === 'undefined') return false;
      const canvas = document.createElement('canvas');
      canvas.width = 1; canvas.height = 1;
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.8));
      return blob?.type === 'image/webp';
    } catch { return false; }
  })();
  return webpSupport;
}

/** `canvas.toBlob` en forma de promesa. `null` si el navegador no puede. */
export function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    try { canvas.toBlob((blob) => resolve(blob), mime, quality); }
    catch { resolve(null); }
  });
}

/**
 * Codifica el canvas al mejor formato disponible.
 *
 * La calidad de WebP se pide un poco más alta que la de JPEG para el mismo
 * resultado visual: aun así el archivo sale bastante más pequeño.
 */
export async function encodeCanvas(
  canvas: HTMLCanvasElement,
  { jpegQuality = 0.6, webpQuality = 0.72 }: { jpegQuality?: number; webpQuality?: number } = {},
): Promise<EncodedImage | null> {
  if (await supportsWebP()) {
    const blob = await canvasToBlob(canvas, WEBP.mime, webpQuality);
    if (blob && blob.type === WEBP.mime && blob.size > 0) return { blob, ext: WEBP.ext, mime: WEBP.mime };
  }
  const blob = await canvasToBlob(canvas, JPEG.mime, jpegQuality);
  if (!blob || blob.size === 0) return null;
  return { blob, ext: JPEG.ext, mime: JPEG.mime };
}

/**
 * Lee un archivo del carrete de fotos como imagen dibujable.
 *
 * `createImageBitmap` decodifica fuera del hilo principal y no pasa por
 * base64: el camino viejo (FileReader → data URL → `new Image()`) mantenía en
 * memoria la foto original, su copia en base64 y la imagen decodificada a la
 * vez. `imageOrientation: 'from-image'` aplica la rotación EXIF al dibujar,
 * que es justo lo que hacía que las fotos de móvil salieran tumbadas.
 *
 * Al dibujar en canvas se pierden TODOS los metadatos del archivo original
 * —GPS, modelo del terminal, número de serie—: la foto que se sube no los
 * lleva. Es un efecto del revelado, no un extra: no hay ninguna ruta en la app
 * por la que el archivo original llegue a Storage.
 */
export async function decodeImageFile(file: Blob): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === 'function') {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch { /* formato raro o navegador quisquilloso: se prueba con <img> */ }
  }
  const url = URL.createObjectURL(file);
  try {
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      // `window.Image` y no `Image`: en un módulo que importe `next/image` el
      // nombre corto puede estar tapado.
      const img = new window.Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('No se pudo leer la imagen'));
      img.src = url;
    });
  } finally {
    // El <img> ya tiene los bytes decodificados: el object URL sobra desde ya.
    URL.revokeObjectURL(url);
  }
}

/** Suelta un ImageBitmap en cuanto deja de hacer falta; un <img> no necesita nada. */
export function releaseImage(source: ImageBitmap | HTMLImageElement | null | undefined): void {
  if (source && typeof (source as ImageBitmap).close === 'function') (source as ImageBitmap).close();
}
