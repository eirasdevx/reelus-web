'use client';

/* ------------------- muestras: una por película --------------------- *
 *  Cada receta revelada sobre su foto de ejemplo (la misma que en la portada). Es lo que se enseña allí donde
 *  hay que elegir película —la ficha del carrete, el dial de la cámara y el
 *  muestrario—, para que nadie escoja a ciegas: el nombre no dice cómo va a
 *  quedar la foto, la foto sí.
 *
 *  Se revelan una sola vez por sesión y se reparten desde aquí: son dieciséis
 *  pasadas de canvas con color píxel a píxel, demasiado caras para repetirlas
 *  cada vez que se abre una pantalla. Si la escena no carga, el objeto vacío
 *  deja a cada sitio con su respaldo de siempre (el degradado de la película).
 *
 *  Salen como object URL y no como data URL: cinco imágenes en base64 son
 *  cinco cadenas enormes vivas todo el rato en un móvil que va justo de
 *  memoria. No se revocan a propósito —son cinco blobs diminutos que duran lo
 *  que la sesión— porque revocarlos dejaría el muestrario en blanco en cuanto
 *  se volviera a abrir cualquier pantalla.
 * ------------------------------------------------------------------- */

import { useEffect, useState } from 'react';
import { FILMS } from './films';
import { DEFAULT_RECIPE, lookFor } from './recipe';
import { canvasToObjectUrl, developFrame } from '@/features/camera/image-processor';
import { logEvent } from '@/services/observability/log';
import { samplePhotos } from '@/components/landing/photos';
import { films as landingFilms, type SamplePhotoId } from '@/lib/site';

/* Cada película se enseña sobre la misma foto de paisaje (CC0) que le toca en
 * la portada, para que el muestrario de la app y el de la web cuenten lo mismo.
 * La que no sale en la portada (ORIGINAL, sin filtro) usa el lago. */
const DEFAULT_PHOTO: SamplePhotoId = 'lago';
const photoFor = (filmId: string): SamplePhotoId =>
  landingFilms.find((f) => f.id === filmId)?.photo ?? DEFAULT_PHOTO;

/* Las fotos se sirven desde el propio origen, así que el canvas no queda
 * marcado y getImageData (el grano) sigue funcionando. */
function loadScene(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('No se pudo cargar la imagen de muestra'));
    img.src = src;
  });
}

export type Samples = Record<string, string | null>;

let samplesPromise: Promise<Samples> | null = null;

export function filmSamples(): Promise<Samples> {
  if (!samplesPromise) {
    // Cada foto se descarga una sola vez aunque la compartan varias películas.
    const scenes = new Map<SamplePhotoId, Promise<HTMLImageElement>>();
    const sceneFor = (id: SamplePhotoId) => {
      if (!scenes.has(id)) scenes.set(id, loadScene(samplePhotos[id].image.src));
      return scenes.get(id)!;
    };
    samplesPromise = Promise.all(FILMS.map(async (f) => {
      const scene = await sceneFor(photoFor(f.id));
      const canvas = developFrame(scene, Date.now(), lookFor({ ...DEFAULT_RECIPE, filmId: f.id }), { maxEdge: 300, noStamp: true });
      return [f.id, canvas ? await canvasToObjectUrl(canvas, 0.72) : null] as const;
    }))
      .then((entries) => Object.fromEntries(entries) as Samples)
      // Que falle solo deja el muestrario con degradados, así que el motivo se
      // dice en voz alta: callarlo fue lo que escondió el choque de `Image`.
      .catch((error) => {
        console.error('No se pudieron revelar las muestras:', error);
        logEvent('photo_processing_failed', { paso: 'muestrario' });
        return {} as Samples;
      });
  }
  return samplesPromise;
}

/** `null` mientras se revela; después, un mapa id de película → URL. */
export function useFilmSamples(): Samples | null {
  const [samples, setSamples] = useState<Samples | null>(null);
  useEffect(() => {
    let alive = true;
    void filmSamples().then((s) => { if (alive) setSamples(s); });
    return () => { alive = false; };
  }, []);
  return samples;
}
