/* ------------------------------------------------------------------ *
 *  LA RECETA Y SU "LOOK" — `PhotoRecipe` + `RecipeLook` de la app
 *
 *  Película, objetivo, estilo e intensidad. De ahí sale todo lo que usan
 *  tanto el revelado (`image-processor.ts`) como el visor en vivo: la matriz
 *  de color compuesta, la viñeta, el grano, la fuga de luz y si se imprime la
 *  fecha. Lo que se ve al encuadrar es lo que se revela.
 * ------------------------------------------------------------------ */

import {
  DEFAULT_FILM_ID, IDENTITY, LENSES, STYLES, filmById, fromGrade, lensById, lerp, resolveFilmId, styleById, then,
  type Film, type Lens, type Matrix5, type Style,
} from './films.ts';

export type Recipe = { filmId: string; lensId: string; styleId: string; intensity: number };

export const DEFAULT_RECIPE: Recipe = {
  filmId: DEFAULT_FILM_ID, lensId: LENSES[0].id, styleId: STYLES[0].id, intensity: 1,
};

/** Viñeta máxima combinada (película + estilo). */
export const MAX_VIGNETTE = 0.85;

/* Geometría compartida por el revelado y el visor, relativa al fotograma. */
export const DATE_STAMP_HEIGHT = 0.045;
export const DATE_STAMP_MARGIN = 0.06;
export const LIGHT_LEAK_X = 1.0;
export const LIGHT_LEAK_Y = 0.12;
export const LIGHT_LEAK_RADIUS = 0.75;

export type Look = {
  film: Film;
  lens: Lens;
  style: Style;
  intensity: number;
  /** Película y luego estilo, compuestas y escaladas por la intensidad. 5x5. */
  color: Matrix5;
  vignette: number;
  grain: number;
  grainSize: number;
  lightLeak: number;
  dateStamp: boolean;
  /** El objetivo cambia la geometría o añade halo: no se ve en el visor. */
  hasLensEffect: boolean;
  /** La matriz es la identidad: no hace falta filtrar nada. */
  neutral: boolean;
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function lookFor(recipe: Recipe): Look {
  const film = filmById(recipe.filmId);
  const lens = lensById(recipe.lensId);
  const style = styleById(recipe.styleId);
  const intensity = clamp(Number.isFinite(recipe.intensity) ? recipe.intensity : 1, 0, 1);

  const color = then(lerp(fromGrade(film.grade), intensity), lerp(fromGrade(style.grade), intensity));
  const hasLensEffect = intensity > 0 && (
    (lens.kind === 'fisheye' && lens.distortion > 0) || (lens.kind === 'softfocus' && lens.glowAmount > 0)
  );

  return {
    film, lens, style, intensity, color,
    vignette: clamp((film.vignette + style.vignette) * intensity, 0, MAX_VIGNETTE),
    grain: clamp(film.grain * intensity, 0, 1),
    grainSize: film.grainSize,
    lightLeak: clamp(film.lightLeak * intensity, 0, 1),
    dateStamp: film.dateStamp && intensity > 0,
    hasLensEffect,
    neutral: color.every((v, i) => Math.abs(v - IDENTITY[i]) < 1e-6),
  };
}

/** La matriz en el formato de `feColorMatrix` (4x5, traslaciones 0..1). */
export const matrixValues = (m: Matrix5): string => m.slice(0, 20).map((v) => +v.toFixed(6)).join(' ');

/* --------------------- la última receta usada ----------------------- *
 *  Como `SettingsService.LastRecipe` en la app: el visor se abre con lo que
 *  se usó la última vez.
 * ------------------------------------------------------------------ */
const KEY = 'reelus:receta';

export function readRecipe(): Recipe {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null') as Partial<Recipe> | null;
    if (!raw) return DEFAULT_RECIPE;
    return {
      filmId: typeof raw.filmId === 'string' ? filmById(resolveFilmId(raw.filmId)).id : DEFAULT_RECIPE.filmId,
      lensId: typeof raw.lensId === 'string' ? lensById(raw.lensId).id : DEFAULT_RECIPE.lensId,
      styleId: typeof raw.styleId === 'string' ? styleById(raw.styleId).id : DEFAULT_RECIPE.styleId,
      intensity: typeof raw.intensity === 'number' ? clamp(raw.intensity, 0, 1) : 1,
    };
  } catch {
    return DEFAULT_RECIPE;
  }
}

export function saveRecipe(recipe: Recipe): void {
  try { localStorage.setItem(KEY, JSON.stringify(recipe)); } catch { /* modo privado */ }
}
