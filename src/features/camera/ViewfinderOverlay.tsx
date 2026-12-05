'use client';

/* --------------------- la receta en vivo sobre el visor ------------------ *
 *  Lo mismo que hace la app móvil al encuadrar:
 *
 *  · El COLOR con la misma matriz que el revelado. En Android va como
 *    `ColorMatrixColorFilter` sobre la vista previa; aquí como un filtro SVG
 *    `feColorMatrix` sobre el <video>, que es exactamente la misma operación.
 *  · Encima, lo que un filtro de color no puede hacer (`ViewfinderOverlay.cs`):
 *    fuga de luz, viñeta y la fecha que se va a imprimir.
 *  · El grano NO se pinta: a tamaño de pantalla son motas falsas. Va en la foto.
 * ------------------------------------------------------------------------ */

import React, { useEffect, useState } from 'react';
import { DATE_STAMP_RGB, LIGHT_LEAK_RGB, stampText } from '@/features/films/films';
import {
  DATE_STAMP_HEIGHT, DATE_STAMP_MARGIN, LIGHT_LEAK_RADIUS, LIGHT_LEAK_X, LIGHT_LEAK_Y, matrixValues, type Look,
} from '@/features/films/recipe';
import { MONO } from '@/features/ui/theme';

export const LIVE_GRADE_ID = 'reelus-live-grade';

/** El filtro SVG que usa el <video> con `filter: url(#reelus-live-grade)`. */
export function LiveGradeFilter({ look }: { look: Look }) {
  return (
    <svg width="0" height="0" aria-hidden="true" style={{ position: 'absolute', width: 0, height: 0 }}>
      <filter id={LIVE_GRADE_ID} colorInterpolationFilters="sRGB" x="0" y="0" width="100%" height="100%">
        <feColorMatrix type="matrix" values={matrixValues(look.color)} />
      </filter>
    </svg>
  );
}

/** La fecha con su propio segundero, para no repintar el visor entero cada segundo. */
function StampNow({ format, size, margin }: { format: string; size: number; margin: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const texto = stampText(now, format);
  if (!texto) return null;
  const [r, g, b] = DATE_STAMP_RGB;
  return (
    <div className="absolute" style={{
      right: margin, bottom: margin, fontFamily: MONO, fontWeight: 700, fontSize: size, lineHeight: 1,
      color: `rgba(${r},${g},${b},0.92)`, textShadow: `0 0 ${size * 0.35}px rgba(${r},${g},${b},0.6)`,
      whiteSpace: 'nowrap',
    }}>{texto}</div>
  );
}

/** `forceStamp`: el fechador de la cámara libre puesto en "Sí", con o sin película que lo lleve. */
type Props = { look: Look; width: number; height: number; stampFormat: string; forceStamp?: boolean };

export function ViewfinderOverlay({ look, width, height, stampFormat, forceStamp }: Props) {
  if (width <= 0 || height <= 0) return null;
  const short = Math.min(width, height);
  const [lr, lg, lb] = LIGHT_LEAK_RGB;
  // En el visor la fuga va con alfa normal y algo más suave que en la foto (que la funde en trama).
  const core = Math.min(1, Math.max(0, look.lightLeak * 0.6));
  const leakRadius = Math.max(width, height) * LIGHT_LEAK_RADIUS;
  const v = Math.min(1, Math.max(0, look.vignette));
  const showStamp = (look.dateStamp || forceStamp === true) && stampFormat !== 'ninguno';

  return (
    <div className="absolute inset-0 pointer-events-none" style={{ overflow: 'hidden', borderRadius: 'inherit' }}>
      {look.lightLeak > 0.001 && (
        <div className="absolute inset-0" style={{
          background: `radial-gradient(circle ${leakRadius}px at ${LIGHT_LEAK_X * 100}% ${LIGHT_LEAK_Y * 100}%, `
            + `rgba(${lr},${lg},${lb},${core}) 0%, rgba(${lr},${lg},${lb},${core / 3}) 45%, rgba(${lr},${lg},${lb},0) 100%)`,
        }} />
      )}
      {v > 0.001 && (
        <div className="absolute inset-0" style={{
          // Círculo sobre la semidiagonal (farthest-corner desde el centro), como en la foto.
          background: `radial-gradient(circle farthest-corner at 50% 50%, rgba(0,0,0,0) 0%, rgba(0,0,0,0) 55%, rgba(0,0,0,${v}) 100%)`,
        }} />
      )}
      {showStamp && (
        <StampNow format={stampFormat} size={Math.max(9, short * DATE_STAMP_HEIGHT)} margin={short * DATE_STAMP_MARGIN} />
      )}
    </div>
  );
}
