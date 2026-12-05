/* ------------------------------------------------------------------ *
 *  EXPORTAR Y COMPARTIR — `ExportService` de la app
 *
 *  En el móvil la foto va a Imágenes/ReelUs o a la hoja de compartir del
 *  sistema. En el navegador, lo mismo con lo que hay: una descarga normal y
 *  la Web Share API con el archivo (donde no la haya, se descarga).
 * ------------------------------------------------------------------ */

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Se da un respiro antes de revocar: algunos navegadores leen la URL tarde.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export type ShareResult = 'compartida' | 'descargada' | 'cancelada';

/** Abre la hoja de compartir con la foto; sin soporte, la descarga. */
export async function shareBlob(blob: Blob, filename: string, title = 'ReelUs'): Promise<ShareResult> {
  const file = new File([blob], filename, { type: blob.type || 'image/jpeg' });
  const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean };
  if (typeof nav.share === 'function' && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title });
      return 'compartida';
    } catch (error) {
      // Cerrar la hoja no es un fallo.
      if (error instanceof DOMException && error.name === 'AbortError') return 'cancelada';
    }
  }
  downloadBlob(blob, filename);
  return 'descargada';
}

/** Compartir texto (el código de un carrete). `false` si no hay hoja de compartir. */
export async function shareText(text: string, title: string): Promise<boolean> {
  if (typeof navigator.share !== 'function') return false;
  try {
    await navigator.share({ title, text });
    return true;
  } catch (error) {
    return error instanceof DOMException && error.name === 'AbortError';
  }
}
