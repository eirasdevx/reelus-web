/* ------------------------------- el zoom ----------------------------- *
 *  Tres pasos —1× 1,5× 2×— y la decisión de CÓMO se consigue cada uno en el
 *  terminal que haya delante. Aquí no se toca la cámara: esto solo reparte el
 *  trabajo, y por eso se puede probar sin navegador.
 *
 *  HAY DOS MANERAS DE ACERCAR, Y NO VALEN LO MISMO:
 *
 *  1. LA PISTA. `MediaStreamTrack` puede exponer la capacidad `zoom`, y
 *     entonces es el propio sensor el que acerca: el fotograma sigue llegando
 *     con todos sus píxeles y la foto no pierde nada. Es siempre la primera
 *     opción. Chrome en Android la expone casi siempre; Safari no la expone
 *     nunca.
 *
 *  2. EL RECORTE. Si la pista no sabe acercar, o no llega tan lejos como se le
 *     pide, se recorta el fotograma por el centro y se agranda. Se ve
 *     exactamente igual en el visor, pero la foto sale con menos píxeles —a 2×
 *     son la cuarta parte—, y como el revelado no amplía nunca (`fitInside`),
 *     el archivo sale más pequeño. Es el respaldo, no el plan.
 *
 *  Los dos caminos se combinan: si la pista llega hasta 1,5× y se piden 2×, la
 *  pista pone lo que sabe y el recorte pone el resto.
 *
 *  NO HAY 0,5×. Acercar se puede recortando, pero ALEJAR necesita un cristal que
 *  vea más ancho, y eso ni se recorta ni se inventa: o lo da la pista, o hay que
 *  abrir otra cámara y rezar por que el terminal la publique con el nombre
 *  puesto. Un paso que en la mitad de los terminales aparece apagado no es un
 *  paso, es una promesa a medias.
 * --------------------------------------------------------------------- */

import type { Facing } from './use-camera';

/** Los pasos del mando, en el orden en que se pintan. */
export const ZOOM_STEPS = [1, 1.5, 2] as const;
export type ZoomStep = (typeof ZOOM_STEPS)[number];

/** El paso de partida: el objetivo tal cual. */
export const ZOOM_DEFAULT: ZoomStep = 1;

/**
 * Qué pasos se ofrecen con cada objetivo.
 *
 * EN LA FRONTAL, SOLO 1×. La cámara de los selfies no tiene zoom óptico en
 * ningún terminal, así que cualquier paso saldría entero del recorte: acercar
 * ahí es tirar píxeles de una cámara que ya suele ser la peor de las dos, para
 * ver lo mismo un poco más grande. Se hace mejor acercando el brazo.
 */
export function zoomStepsFor(facing: Facing): readonly ZoomStep[] {
  return facing === 'user' ? [ZOOM_DEFAULT] : ZOOM_STEPS;
}

/** Lo que la pista dice que sabe hacer. `null` = no lo expone (Safari). */
export type ZoomCaps = { min: number; max: number; step?: number } | null;

/**
 * Qué valor de la capacidad `zoom` significa "el objetivo tal cual".
 *
 * La unidad no está en la norma: casi todos los navegadores cuentan en aumentos
 * —1 es 1×— pero hay implementaciones que cuentan en tanto por ciento, y ahí el
 * 1× es 100. La regla que cubre las dos: si el mínimo que declara la pista es
 * mayor que 1, ESE mínimo es su 1×; nadie publica una cámara cuyo tope inferior
 * sea acercar.
 */
export function zoomBase(caps: ZoomCaps): number {
  if (!caps || !(caps.min > 0)) return 1;
  return caps.min > 1 ? caps.min : 1;
}

/** Cómo se reparte un paso de zoom entre la pista y el recorte. */
export type ZoomPlan = {
  /** Qué pedirle a la pista con `applyConstraints`, o `null` si no sabe acercar. */
  hardware: number | null;
  /** Lo que queda por hacer recortando el fotograma. Siempre ≥ 1. */
  digital: number;
};

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/** El valor que la pista puede dar de verdad: dentro del rango y en su rejilla. */
function reachable(want: number, caps: NonNullable<ZoomCaps>): number {
  const v = clamp(want, caps.min, caps.max);
  const paso = caps.step;
  if (!paso || !(paso > 0)) return v;
  /* Hacia ABAJO y no al más cercano: pasarse de lo pedido no se puede corregir
   * —el recorte solo acerca—, quedarse corto sí, y lo que falte lo pone él. */
  const n = Math.floor((v - caps.min) / paso);
  return clamp(caps.min + n * paso, caps.min, caps.max);
}

/**
 * Cómo dar un paso de zoom con lo que tiene esta pista.
 *
 * `caps` son las de la pista que está viva AHORA, así que el reparto se rehace
 * solo al voltear el objetivo o al volver de segundo plano.
 */
export function planZoom(step: number, caps: ZoomCaps): ZoomPlan {
  const nada: ZoomPlan = { hardware: null, digital: 1 };
  if (!(step > 0)) return nada;

  const base = zoomBase(caps);

  /* VOLVER A 1× ES UNA ORDEN, no la ausencia de orden: si la pista se quedó
   * acercada, hay que decirle que vuelva a su base. Devolver aquí "nada que
   * hacer" dejaba el 2× puesto al pulsar 1×. */
  if (step <= 1) return caps ? { hardware: base, digital: 1 } : nada;

  const quiere = base * step;
  if (!caps || caps.max <= base) return { hardware: null, digital: step };

  const dado = reachable(quiere, caps);
  const resto = quiere / dado;
  return {
    hardware: dado,
    // Un pelo por encima de 1 por el redondeo de la rejilla no es zoom: es ruido.
    digital: resto > 1.001 ? resto : 1,
  };
}

/** Cómo se escribe un paso en el botón: `1×`, `1,5×`, `2×`. */
export function zoomLabel(step: number): string {
  return `${String(step).replace('.', ',')}×`;
}
