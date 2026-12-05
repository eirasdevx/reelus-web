/* ---------------------------- el revelado ---------------------------- *
 *  Aquí se aplica la receta sobre el fotograma crudo, con el MISMO orden y
 *  los MISMOS números que `PhotoProcessor.cs` de la app móvil:
 *
 *    geometría (ojo de pez) → color (película y estilo en una sola matriz)
 *    → halo del soft focus → fuga de luz → viñeta → grano → fecha.
 *
 *  Lo que sale de aquí es un CANVAS, no una imagen codificada. Quien llame
 *  decide después en qué formato quiere los bytes (`encodeCanvas`) y a qué
 *  tamaño quiere la miniatura, y así el revelado se hace UNA vez: antes la
 *  miniatura volvía a decodificar la foto grande desde su data URL.
 *
 *  Privacidad: la foto que se sube no es el archivo del sensor ni el de la
 *  galería, es este canvas. Dibujar en canvas descarta todos los metadatos del
 *  original —GPS, modelo del terminal, fecha de fábrica—, así que ninguna foto
 *  publicada puede delatar dónde se hizo. No hay ninguna ruta en la app por la
 *  que el archivo original llegue a Storage.
 * --------------------------------------------------------------------- */

import { DATE_STAMP_RGB, LIGHT_LEAK_RGB, stampText, type Matrix5 } from '@/features/films/films';
import {
  DATE_STAMP_HEIGHT, DATE_STAMP_MARGIN, LIGHT_LEAK_RADIUS, LIGHT_LEAK_X, LIGHT_LEAK_Y, type Look,
} from '@/features/films/recipe';
import { canvasToBlob, encodeCanvas, type EncodedImage } from '@/services/images/encode';
import { cropRect, fitInside } from './frame-geometry';
import { logEvent } from '@/services/observability/log';

export const MONO = "'SF Mono', 'Roboto Mono', 'Courier New', monospace";

/** Cualquier cosa dibujable de la que se pueda averiguar el tamaño. */
export type Frame = HTMLVideoElement | HTMLImageElement | ImageBitmap | HTMLCanvasElement;

/**
 * LADO LARGO de la foto revelada: 960 px.
 *
 * El lado largo y no el ancho, que es lo que había antes: forzar el ANCHO a 960
 * hacía que una foto vertical saliera de 960×1280 —el doble de píxeles que una
 * horizontal, y por tanto el doble de bytes al subir y en cada descarga— solo
 * por girar el móvil. Acotando el lado largo, una foto sale 960×720 y la otra
 * 720×960: la misma cuenta cueste lo que cueste la postura.
 *
 * 960 es el término medio entre lo que se ve y lo que cuesta. La pista llega a
 * 1440 px, pero guardar ahí sería multiplicar por dos los bytes, y cada byte se
 * paga DOS veces —al subir y en cada descarga de cada persona del carrete—, que
 * es la restricción real del proyecto. La miniatura de la tira sigue saliendo
 * de aquí a 240 px, así que la cuadrícula no paga nada de esto.
 */
export const CAPTURE_LONG_EDGE = 960;

export type DevelopOptions = {
  /** Lado largo del revelado. El otro lo pone la forma de la fuente. */
  maxEdge?: number;
  /**
   * La forma que va a tener la foto, si no es la de la fuente: se toma el
   * recorte centrado con esa relación. Es lo que le pasa el visor para que una
   * foto hecha con el móvil de pie salga vertical aunque la cámara entregue su
   * fotograma tumbado —lo que hace media Android—, y el recorte es EXACTAMENTE
   * la ventana clara que se estaba viendo: lo de fuera se enseña atenuado y no
   * entra en el archivo.
   *
   * Sin esto se revela el fotograma entero, que es lo que quieren el muestrario
   * y las fotos elegidas de la galería: ahí no hay visor con el que casar.
   */
  aspect?: number;
  /**
   * El zoom DIGITAL que quedó por hacer después de pedirle a la pista lo que
   * supiera (`planZoom` en `zoom.ts`). Encoge el recorte por el centro, que es
   * exactamente lo que el visor está enseñando ampliado.
   *
   * Cuesta píxeles y no se disimula: a 2× el recorte tiene la cuarta parte de
   * superficie y `fitInside` no amplía, así que el archivo sale más pequeño.
   * Donde el zoom lo hace la pista esto se queda en 1 y no se pierde nada.
   */
  zoom?: number;
  stamp?: string;
  noStamp?: boolean;
  /** Imprime la fecha aunque la película no la lleve: el fechador en "Sí" de la cámara libre. */
  forceStamp?: boolean;
};

const clamp255 = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);

function sizeOf(source: Frame): { w: number; h: number } {
  const w = (source as HTMLVideoElement).videoWidth || (source as HTMLImageElement).naturalWidth || (source as ImageBitmap).width || 0;
  const h = (source as HTMLVideoElement).videoHeight || (source as HTMLImageElement).naturalHeight || (source as ImageBitmap).height || 0;
  return { w, h };
}

/* ------------------- pasos del revelado (PhotoProcessor) ------------------ */

/** Matriz de color sobre los píxeles: `SKColorFilter.CreateColorMatrix`. */
function applyColorMatrix(d: Uint8ClampedArray, m: Matrix5): void {
  const [a0, a1, a2, a3, a4, b0, b1, b2, b3, b4, c0, c1, c2, c3, c4] = m;
  // Traslaciones en 0..1 → 0..255; la columna alfa (a3, b3, c3) multiplica a 1.
  const ta = (a3 + a4) * 255, tb = (b3 + b4) * 255, tc = (c3 + c4) * 255;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    d[i] = a0 * r + a1 * g + a2 * b + ta;
    d[i + 1] = b0 * r + b1 * g + b2 * b + tb;
    d[i + 2] = c0 * r + c1 * g + c2 * b + tc;
  }
}

/**
 * Ojo de pez: r_src = r_dst · (1 + k r²) / (1 + k). El centro se amplía, los
 * bordes se comprimen y las esquinas se quedan en su sitio, sin bordes vacíos.
 * Muestreo bilineal, como `ApplyFisheye`.
 */
function applyFisheye(src: Uint8ClampedArray, w: number, h: number, k: number): Uint8ClampedArray {
  const dst = new Uint8ClampedArray(src.length);
  const cx = (w - 1) / 2, cy = (h - 1) / 2;
  const rmax = Math.sqrt(cx * cx + cy * cy);
  const norm = 1 / (1 + k);
  for (let y = 0; y < h; y++) {
    const dy = (y - cy) / rmax;
    for (let x = 0; x < w; x++) {
      const dx = (x - cx) / rmax;
      const f = (1 + k * (dx * dx + dy * dy)) * norm;
      const sx = Math.min(w - 1, Math.max(0, cx + dx * f * rmax));
      const sy = Math.min(h - 1, Math.max(0, cy + dy * f * rmax));
      const x0 = sx | 0, y0 = sy | 0;
      const x1 = Math.min(x0 + 1, w - 1), y1 = Math.min(y0 + 1, h - 1);
      const fx = sx - x0, fy = sy - y0;
      const p00 = (y0 * w + x0) * 4, p10 = (y0 * w + x1) * 4, p01 = (y1 * w + x0) * 4, p11 = (y1 * w + x1) * 4;
      const o = (y * w + x) * 4;
      for (let c = 0; c < 4; c++) {
        const top = src[p00 + c] + (src[p10 + c] - src[p00 + c]) * fx;
        const bottom = src[p01 + c] + (src[p11 + c] - src[p01 + c]) * fx;
        dst[o + c] = top + (bottom - top) * fy + 0.5;
      }
    }
  }
  return dst;
}

/** ¿Entiende este navegador `ctx.filter`? (Safari antiguo no.) */
function canvasFilterWorks(ctx: CanvasRenderingContext2D): boolean {
  if (typeof ctx.filter !== 'string') return false;
  const prev = ctx.filter;
  ctx.filter = 'blur(1px)';
  const ok = ctx.filter === 'blur(1px)';
  ctx.filter = prev;
  return ok;
}

/** Copia desenfocada (gaussiana de desviación `sigma`). */
function blurredCopy(source: HTMLCanvasElement, sigma: number): HTMLCanvasElement {
  const { width: W, height: H } = source;
  const out = document.createElement('canvas');
  out.width = W; out.height = H;
  const octx = out.getContext('2d');
  if (!octx) return out;
  if (canvasFilterWorks(octx)) {
    octx.filter = `blur(${sigma}px)`;
    octx.drawImage(source, 0, 0);
    octx.filter = 'none';
    return out;
  }
  // Sin `ctx.filter`: reducir y volver a ampliar con suavizado da un desenfoque parecido.
  const f = Math.max(1, sigma * 1.5);
  const small = document.createElement('canvas');
  small.width = Math.max(1, Math.round(W / f)); small.height = Math.max(1, Math.round(H / f));
  const sctx = small.getContext('2d');
  if (!sctx) return out;
  sctx.imageSmoothingQuality = 'high';
  sctx.drawImage(source, 0, 0, small.width, small.height);
  octx.imageSmoothingQuality = 'high';
  octx.drawImage(small, 0, 0, W, H);
  return out;
}

/** Halo del Soft Focus: copia desenfocada fundida en modo trama. */
function drawSoftGlow(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, look: Look): void {
  const sigma = Math.max(1, Math.min(canvas.width, canvas.height) * look.lens.glowRadius);
  const blurred = blurredCopy(canvas, sigma);
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  ctx.globalAlpha = Math.min(1, Math.max(0, look.lens.glowAmount * look.intensity));
  ctx.drawImage(blurred, 0, 0);
  ctx.restore();
  blurred.width = 0; blurred.height = 0;
}

/** Fuga de luz cálida desde la esquina superior derecha, en modo trama. */
function drawLightLeak(ctx: CanvasRenderingContext2D, w: number, h: number, strength: number): void {
  const [r, g, b] = LIGHT_LEAK_RGB;
  const x = w * LIGHT_LEAK_X, y = h * LIGHT_LEAK_Y;
  const radius = Math.max(w, h) * LIGHT_LEAK_RADIUS;
  const core = Math.min(255, Math.max(0, strength * 200)) | 0;
  const grad = ctx.createRadialGradient(x, y, 0, x, y, radius);
  grad.addColorStop(0, `rgba(${r},${g},${b},${core / 255})`);
  grad.addColorStop(0.45, `rgba(${r},${g},${b},${((core / 3) | 0) / 255})`);
  grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

/** Viñeta circular sobre la semidiagonal: limpia hasta el 55 % y negra al borde. */
function drawVignette(ctx: CanvasRenderingContext2D, w: number, h: number, strength: number): void {
  const radius = Math.sqrt(w * w + h * h) / 2;
  const edge = (Math.min(255, Math.max(0, strength * 255)) | 0) / 255;
  const grad = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, radius);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0)');
  grad.addColorStop(1, `rgba(0,0,0,${edge})`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
}

const GRAIN_TILE = 128;

/** Generador con semilla (mulberry32): el mismo grano para la misma semilla. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Losa gris neutro (128) con ruido gaussiano: en modo superponer, 128 no cambia nada. */
function grainTile(seed: number): HTMLCanvasElement | null {
  const tile = document.createElement('canvas');
  tile.width = GRAIN_TILE; tile.height = GRAIN_TILE;
  const tctx = tile.getContext('2d');
  if (!tctx) return null;
  const img = tctx.createImageData(GRAIN_TILE, GRAIN_TILE);
  const d = img.data;
  const rnd = seeded(seed);
  for (let i = 0; i < d.length; i += 4) {
    const u1 = 1 - rnd(), u2 = rnd();
    const g = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    const v = clamp255(Math.round(128 + g * 30));
    d[i] = v; d[i + 1] = v; d[i + 2] = v; d[i + 3] = 255;
  }
  tctx.putImageData(img, 0, 0);
  return tile;
}

/** Grano fino de película: una losa repetida en modo superponer. */
function drawGrain(ctx: CanvasRenderingContext2D, w: number, h: number, amount: number, size: number, seed: number): void {
  const tile = grainTile(seed);
  if (!tile) return;
  const pattern = ctx.createPattern(tile, 'repeat');
  if (!pattern) return;
  // Un texel por píxel hasta un lado corto de 2200 px.
  const scale = size * Math.max(1, Math.min(w, h) / 2200);
  if (typeof DOMMatrix !== 'undefined') pattern.setTransform(new DOMMatrix([scale, 0, 0, scale, 0, 0]));
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.globalCompositeOperation = 'overlay';
  ctx.globalAlpha = Math.min(1, Math.max(0, amount));
  ctx.fillStyle = pattern;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

/** La fecha naranja abajo a la derecha, con el halo de una impresión LED. */
function drawDateStamp(ctx: CanvasRenderingContext2D, w: number, h: number, text: string): void {
  const short = Math.min(w, h);
  const size = Math.max(8, short * DATE_STAMP_HEIGHT);
  const x = w - short * DATE_STAMP_MARGIN;
  const y = h - short * DATE_STAMP_MARGIN;
  const [r, g, b] = DATE_STAMP_RGB;
  ctx.save();
  ctx.font = `bold ${size}px ${MONO}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'alphabetic';
  // Halo: desenfoque de desviación 0.12·tamaño (shadowBlur es el doble de la desviación).
  ctx.shadowColor = `rgba(${r},${g},${b},${150 / 255})`;
  ctx.shadowBlur = size * 0.24;
  ctx.fillStyle = `rgba(${r},${g},${b},${235 / 255})`;
  ctx.fillText(text, x, y);
  ctx.restore();
}

/**
 * Revela el fotograma con la receta. Devuelve el canvas, o `null` si la fuente
 * no está lista.
 *
 * La fecha la imprimen solo las películas que la llevan (como en la app); el
 * carrete decide el formato con `stamp`, o la quita con `'ninguno'`.
 */
export function developFrame(source: Frame | null, ts: number, look: Look, opts: DevelopOptions = {}): HTMLCanvasElement | null {
  if (!source) return null;
  const { w: sw, h: sh } = sizeOf(source);
  if (!sw || !sh) return null;

  /* EL FOTOGRAMA ENTERO Y CON SU FORMA, NI UN PÍXEL MENOS.
   *
   * El canvas hereda la forma de la fuente, así que aquí no se gira nada: si
   * llega un fotograma vertical, el archivo será vertical. Solo se reduce hasta
   * que el lado largo quepa en `maxEdge` (nunca se amplía). Con `aspect` y
   * `zoom` se toma el recorte centrado que el visor enseñaba dentro del marco:
   * lo que se ve dentro del marco es lo que se guarda. */
  const src = cropRect(sw, sh, opts.aspect ?? 0, opts.zoom ?? 1);
  const { w: W, h: H } = fitInside(src.w, src.h, opts.maxEdge || CAPTURE_LONG_EDGE);
  if (!W || !H) return null;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  ctx.drawImage(source, src.x, src.y, src.w, src.h, 0, 0, W, H);

  // 5 + 6 + 7. Geometría y color, en una sola lectura de píxeles.
  const fisheye = look.lens.kind === 'fisheye' && look.lens.distortion > 0 && look.intensity > 0;
  if (fisheye || !look.neutral) {
    const img = ctx.getImageData(0, 0, W, H);
    if (fisheye) img.data.set(applyFisheye(img.data, W, H, look.lens.distortion * look.intensity));
    if (!look.neutral) applyColorMatrix(img.data, look.color);
    ctx.putImageData(img, 0, 0);
  }

  // 8. Efectos.
  if (look.lens.kind === 'softfocus' && look.lens.glowAmount > 0 && look.intensity > 0) drawSoftGlow(ctx, canvas, look);
  if (look.lightLeak > 0.001) drawLightLeak(ctx, W, H, look.lightLeak);
  if (look.vignette > 0.001) drawVignette(ctx, W, H, look.vignette);
  if (look.grain > 0.001) drawGrain(ctx, W, H, look.grain, look.grainSize, (Math.random() * 0x7fffffff) | 0);

  /* La fecha se pinta la ÚLTIMA y sobre el canvas ya orientado, así que sale
   * derecha se haya disparado como se haya disparado. */
  const marca = opts.noStamp || (!look.dateStamp && !opts.forceStamp) ? null : stampText(ts, opts.stamp);
  if (marca) drawDateStamp(ctx, W, H, marca);

  return canvas;
}

/**
 * Una copia pequeña de la foto YA revelada.
 *
 * Se reduce el canvas final, no la escena original: la miniatura enseña
 * exactamente la misma foto —misma película, mismo grano, misma fecha— y no
 * hay dos revelados que puedan salir distintos. Devuelve `null` si el
 * navegador no puede con ello; quien llame se queda entonces con la foto
 * grande, que es lo que había antes de existir las miniaturas.
 */
export async function makeThumb(photo: HTMLCanvasElement, maxEdge = 240, quality = 0.5): Promise<EncodedImage | null> {
  try {
    /* Se acota el lado largo, igual que en el revelado: la miniatura conserva
     * la forma de la foto —vertical si la foto es vertical— y la casilla de la
     * tira ya la recorta con `object-fit: cover` para su cuadrícula. */
    const { w, h } = fitInside(photo.width, photo.height, maxEdge);
    if (!w || !h) return null;
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(photo, 0, 0, w, h);
    // La miniatura se pinta a poco más de cien píxeles: aquí la calidad puede
    // bajar mucho más que en la foto grande sin que se note.
    return await encodeCanvas(canvas, { jpegQuality: quality, webpQuality: quality + 0.08 });
  } catch {
    logEvent('photo_processing_failed', { paso: 'miniatura' });
    return null;
  }
}

/* --------------------- portada: recorte 16:9 ---------------------- */
export async function makeCover(img: Frame): Promise<EncodedImage | null> {
  const W = 720, H = 405;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const { w: iw, h: ih } = sizeOf(img);
  if (!iw || !ih) return null;
  const scale = Math.max(W / iw, H / ih);
  const dw = iw * scale, dh = ih * scale;
  ctx.filter = 'saturate(1.1) contrast(1.06)';
  ctx.drawImage(img, (W - dw) / 2, (H - dh) / 2, dw, dh);
  ctx.filter = 'none';
  const g = ctx.createLinearGradient(0, H * 0.35, 0, H);
  g.addColorStop(0, 'rgba(12,8,6,0)');
  g.addColorStop(1, 'rgba(12,8,6,0.85)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  return encodeCanvas(canvas, { jpegQuality: 0.62, webpQuality: 0.7 });
}

/**
 * Las muestras del catálogo se pintan en un <img>, así que necesitan una URL.
 *
 * Son seis imágenes diminutas que viven toda la sesión (se revelan una vez y se
 * reparten desde `film-samples`), por eso el object URL no se revoca: revocarlo
 * dejaría el catálogo en blanco la próxima vez que se abra una pantalla.
 */
export async function canvasToObjectUrl(canvas: HTMLCanvasElement, quality = 0.72): Promise<string | null> {
  const blob = (await encodeCanvas(canvas, { jpegQuality: quality, webpQuality: quality }))?.blob
    ?? await canvasToBlob(canvas, 'image/jpeg', quality);
  return blob ? URL.createObjectURL(blob) : null;
}
