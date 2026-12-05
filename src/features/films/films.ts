/* ------------------------------------------------------------------ *
 *  PELÍCULAS, OBJETIVOS Y ESTILOS — el mismo catálogo que la app móvil
 *
 *  Copia fiel de `ReelUs.Core/Imaging/ProfileCatalog.cs` (repo
 *  Multiplataforma/reelus): mismos ids, nombres, descripciones y valores. La
 *  receta (película + objetivo + estilo + intensidad) se resuelve en
 *  `recipe.ts` con la misma matriz de color que usa la app, así que una foto
 *  revelada en la web y otra revelada en Android con la misma receta salen
 *  iguales. Si cambia el catálogo de la app, se cambia aquí igual.
 *
 *  Los ids no se tocan nunca: las fotos guardadas los referencian.
 * ------------------------------------------------------------------ */

/** Gradación de color declarativa (`ColorGrade`). Todos los pasos son afines. */
export type ColorGrade = {
  exposure?: number;     // -0.3..0.3
  contrast?: number;     // 0.5..1.6 (1 = neutro)
  saturation?: number;   // 0..1.6 (0 = monocromo)
  temperature?: number;  // -1..1 cálido (+) / frío (-)
  tint?: number;         // -1..1 magenta (+) / verde (-)
  fade?: number;         // 0..1 negros levantados
  redGain?: number;
  greenGain?: number;
  blueGain?: number;
  toneRed?: number;      // virado: -0.15..0.15
  toneGreen?: number;
  toneBlue?: number;
};

export type FilmCategory = 'Sin filtro' | 'Analógico' | 'Cine' | 'B/N' | 'Instantánea' | 'Desechable' | 'Digital';

export type Film = {
  id: string;
  /** Nombre tal cual lo enseña la app (en mayúsculas). */
  name: string;
  /** Descripción de la app. */
  tag: string;
  category: FilmCategory;
  grade: ColorGrade;
  /** Opacidad del grano 0..1. */
  grain: number;
  /** Tamaño del grano 1..4. */
  grainSize: number;
  /** Oscurecimiento de bordes 0..1. */
  vignette: number;
  /** Fuga de luz cálida desde la esquina superior derecha 0..1. */
  lightLeak: number;
  /** Imprime la fecha naranja en la esquina. */
  dateStamp: boolean;
  /** Muestra de color para chapas y puntos (se calcula a partir de la gradación). */
  gradient: string;
};

type FilmDef = Omit<Film, 'gradient' | 'grain' | 'grainSize' | 'vignette' | 'lightLeak' | 'dateStamp' | 'category'> & {
  category?: FilmCategory;
  grain?: number;
  grainSize?: number;
  vignette?: number;
  lightLeak?: number;
  dateStamp?: boolean;
};

const FILM_DEFS: FilmDef[] = [
  {
    id: 'original', name: 'ORIGINAL', category: 'Sin filtro',
    tag: 'Imagen natural sin efectos.', grade: {},
  },

  // ── Analógico ────────────────────────────────────────────────────────
  {
    id: 'golden400', name: 'GOLDEN 400',
    tag: 'Negativo de consumo: cálido, dorado y con grano fino.',
    grade: { exposure: 0.03, contrast: 1.08, saturation: 1.15, temperature: 0.55, tint: 0.05, fade: 0.08, redGain: 1.06, greenGain: 1.02, blueGain: 0.88 },
    grain: 0.10, grainSize: 1.2, vignette: 0.15,
  },
  {
    id: 'portrait160', name: 'PORTRAIT 160',
    tag: 'Negativo de retrato: pieles suaves, pastel y contraste bajo.',
    grade: { exposure: 0.04, contrast: 0.90, saturation: 0.86, temperature: 0.22, tint: 0.06, fade: 0.12, redGain: 1.03, greenGain: 1.01, blueGain: 0.96, toneBlue: 0.01 },
    grain: 0.06, vignette: 0.10,
  },
  {
    id: 'vivid100', name: 'VIVID 100',
    tag: 'Diapositiva: color saturado, cielos profundos y negros densos.',
    grade: { exposure: -0.02, contrast: 1.24, saturation: 1.40, temperature: -0.08, redGain: 1.0, greenGain: 1.03, blueGain: 1.06 },
    grain: 0.05, vignette: 0.18,
  },
  {
    id: 'vintage200', name: 'VINTAGE 200',
    tag: 'Colores desaturados, contraste suave y aspecto envejecido.',
    grade: { exposure: 0.02, contrast: 0.86, saturation: 0.70, temperature: 0.25, tint: 0.08, fade: 0.38, redGain: 1.04, greenGain: 1.0, blueGain: 0.90 },
    grain: 0.14, grainSize: 1.5, vignette: 0.30,
  },
  {
    id: 'expired98', name: 'EXPIRED 98',
    tag: 'Carrete caducado: dominante magenta, negros lavados y fuga de luz.',
    grade: { exposure: 0.05, contrast: 0.84, saturation: 0.72, temperature: 0.30, tint: 0.35, fade: 0.45, redGain: 1.06, greenGain: 0.94, blueGain: 0.92, toneRed: 0.03, toneGreen: -0.01, toneBlue: 0.02 },
    grain: 0.18, grainSize: 1.5, vignette: 0.30, lightLeak: 0.55,
  },
  {
    id: 'cross200', name: 'CROSS 200',
    tag: 'Revelado cruzado: amarillos y verdes intensos, mucho contraste.',
    grade: { contrast: 1.32, saturation: 1.30, temperature: 0.15, tint: -0.25, fade: 0.05, redGain: 1.05, greenGain: 1.08, blueGain: 0.80, toneGreen: 0.02, toneBlue: 0.06 },
    grain: 0.10, vignette: 0.40,
  },

  // ── Cine ─────────────────────────────────────────────────────────────
  {
    id: 'cine500t', name: 'CINE 500T', category: 'Cine',
    tag: 'Película de cine para tungsteno: fría, sombras verdeazuladas.',
    grade: { contrast: 1.12, saturation: 0.95, temperature: -0.45, tint: -0.10, fade: 0.06, redGain: 0.97, greenGain: 1.0, blueGain: 1.08, toneRed: -0.01, toneGreen: 0.015, toneBlue: 0.025 },
    grain: 0.10, grainSize: 1.3, vignette: 0.25,
  },
  {
    id: 'night800', name: 'NIGHT 800', category: 'Cine',
    tag: 'Estética urbana nocturna, contraste pronunciado y tonos fríos.',
    grade: { exposure: -0.04, contrast: 1.30, saturation: 0.92, temperature: -0.60, tint: -0.05, fade: 0.10, redGain: 0.92, greenGain: 1.0, blueGain: 1.12 },
    grain: 0.16, grainSize: 1.4, vignette: 0.35,
  },

  // ── Blanco y negro ───────────────────────────────────────────────────
  {
    id: 'mono400', name: 'MONO 400', category: 'B/N',
    tag: 'Blanco y negro clásico, contraste moderado.',
    grade: { contrast: 1.12, saturation: 0, fade: 0.06 },
    grain: 0.18, grainSize: 1.3, vignette: 0.20,
  },
  {
    id: 'mono3200', name: 'MONO 3200', category: 'B/N',
    tag: 'Blanco y negro forzado: negros profundos y mucho carácter.',
    grade: { exposure: -0.03, contrast: 1.45, saturation: 0 },
    grain: 0.26, grainSize: 1.6, vignette: 0.30,
  },
  {
    id: 'sepia', name: 'SEPIA', category: 'B/N',
    tag: 'Copia virada al sepia, como las fotos de los abuelos.',
    grade: { contrast: 1.02, saturation: 0, fade: 0.22, toneRed: 0.07, toneGreen: 0.025, toneBlue: -0.05 },
    grain: 0.14, grainSize: 1.3, vignette: 0.35,
  },

  // ── Instantánea ──────────────────────────────────────────────────────
  {
    id: 'instant', name: 'INSTANT', category: 'Instantánea',
    tag: 'Foto instantánea: lavada, sombras cian y luces cálidas.',
    grade: { exposure: 0.05, contrast: 0.80, saturation: 0.78, temperature: 0.18, tint: -0.12, fade: 0.40, redGain: 1.02, greenGain: 1.04, blueGain: 0.96, toneRed: -0.005, toneGreen: 0.02, toneBlue: 0.03 },
    grain: 0.06, vignette: 0.38,
  },

  // ── Desechable ───────────────────────────────────────────────────────
  {
    id: 'disposable', name: 'DESECHABLE', category: 'Desechable',
    tag: 'Cámara desechable de día: color vivo, viñeta fuerte y fecha.',
    grade: { exposure: 0.04, contrast: 1.18, saturation: 1.12, temperature: 0.25, tint: -0.15, fade: 0.08, redGain: 1.04, greenGain: 1.05, blueGain: 0.92 },
    grain: 0.12, grainSize: 1.2, vignette: 0.45, dateStamp: true,
  },
  {
    id: 'flash27', name: 'FLASH 27', category: 'Desechable',
    tag: 'Desechable con flash de noche: luz dura, fondo oscuro y fecha.',
    grade: { exposure: 0.10, contrast: 1.28, saturation: 1.05, temperature: -0.05, redGain: 1.02, blueGain: 1.02 },
    grain: 0.10, vignette: 0.60, dateStamp: true,
  },

  // ── Digital ──────────────────────────────────────────────────────────
  {
    id: 'ccd2005', name: 'CCD 2005', category: 'Digital',
    tag: 'Compacta digital de los 2000: balance frío, color vivo, nitidez y fecha.',
    grade: { exposure: 0.04, contrast: 1.15, saturation: 1.22, temperature: -0.30, tint: 0.05, redGain: 0.98, greenGain: 1.0, blueGain: 1.08 },
    vignette: 0.05, dateStamp: true,
  },
  {
    id: 'digi2000', name: 'DIGI 2000', category: 'Digital',
    tag: 'Primera cámara digital: dominante magenta, poco rango y ruido.',
    grade: { exposure: 0.06, contrast: 1.25, saturation: 0.90, temperature: -0.10, tint: 0.30, fade: 0.12, redGain: 1.03, greenGain: 0.95, blueGain: 1.04 },
    grain: 0.08, vignette: 0.10, dateStamp: true,
  },
];

export type LensKind = 'standard' | 'fisheye' | 'softfocus';

export type Lens = {
  id: string;
  name: string;
  tag: string;
  kind: LensKind;
  /** Distorsión de barril del ojo de pez 0..1. */
  distortion: number;
  /** Radio del halo como fracción del lado corto 0..0.05. */
  glowRadius: number;
  /** Opacidad del halo 0..1. */
  glowAmount: number;
};

export const LENSES: Lens[] = [
  { id: 'standard', name: 'Standard', tag: 'Procesamiento neutro.', kind: 'standard', distortion: 0, glowRadius: 0, glowAmount: 0 },
  { id: 'fisheye', name: 'Fisheye', tag: 'Distorsión geométrica de barril simulada digitalmente.', kind: 'fisheye', distortion: 0.85, glowRadius: 0, glowAmount: 0 },
  { id: 'softfocus', name: 'Soft Focus', tag: 'Difusión y suavidad luminosa simuladas digitalmente.', kind: 'softfocus', distortion: 0, glowRadius: 0.012, glowAmount: 0.55 },
];

export type Style = { id: string; name: string; tag: string; grade: ColorGrade; vignette: number };

export const STYLES: Style[] = [
  { id: 'natural', name: 'Natural', tag: 'Sin ajustes adicionales.', grade: {}, vignette: 0 },
  {
    id: 'retro', name: 'Retro', tag: 'Tonos cálidos apagados y negros levantados.',
    grade: { contrast: 0.92, saturation: 0.85, temperature: 0.30, fade: 0.20, redGain: 1.03, blueGain: 0.95 }, vignette: 0.25,
  },
  {
    id: 'cinematic', name: 'Cinematic', tag: 'Contraste de cine, sombras frías y viñeteado.',
    grade: { contrast: 1.14, saturation: 0.90, temperature: -0.15, redGain: 1.04, greenGain: 0.97, blueGain: 1.06, fade: 0.05 }, vignette: 0.35,
  },
  { id: 'matte', name: 'Mate', tag: 'Negros levantados y contraste suave, acabado mate.', grade: { contrast: 0.90, saturation: 0.94, fade: 0.28 }, vignette: 0 },
  { id: 'vivid', name: 'Vivo', tag: 'Más color y algo más de contraste.', grade: { contrast: 1.08, saturation: 1.22 }, vignette: 0 },
];

/* ------------------------- matriz de color ------------------------- *
 *  `ColorMatrix.cs` línea por línea: 5x5 por filas, traslaciones en 0..1
 *  (la disposición de Skia y la de `feColorMatrix`).
 * ------------------------------------------------------------------ */
export type Matrix5 = number[]; // 25 valores

const LR = 0.2126, LG = 0.7152, LB = 0.0722;

export const IDENTITY: Matrix5 = [
  1, 0, 0, 0, 0,
  0, 1, 0, 0, 0,
  0, 0, 1, 0, 0,
  0, 0, 0, 1, 0,
  0, 0, 0, 0, 1,
];

const rows = (r: number[]): Matrix5 => [...r, 0, 0, 0, 0, 1];

const mSaturation = (s: number): Matrix5 => {
  const ir = (1 - s) * LR, ig = (1 - s) * LG, ib = (1 - s) * LB;
  return rows([ir + s, ig, ib, 0, 0, ir, ig + s, ib, 0, 0, ir, ig, ib + s, 0, 0, 0, 0, 0, 1, 0]);
};
const mContrast = (c: number): Matrix5 => {
  const t = 0.5 * (1 - c);
  return rows([c, 0, 0, 0, t, 0, c, 0, 0, t, 0, 0, c, 0, t, 0, 0, 0, 1, 0]);
};
const mOffset = (r: number, g: number, b: number): Matrix5 =>
  rows([1, 0, 0, 0, r, 0, 1, 0, 0, g, 0, 0, 1, 0, b, 0, 0, 0, 1, 0]);
const mGain = (r: number, g: number, b: number): Matrix5 =>
  rows([r, 0, 0, 0, 0, 0, g, 0, 0, 0, 0, 0, b, 0, 0, 0, 0, 0, 1, 0]);
const mFade = (f: number): Matrix5 => {
  const scale = 1 - 0.18 * f, lift = 0.12 * f;
  return rows([scale, 0, 0, 0, lift, 0, scale, 0, 0, lift, 0, 0, scale, 0, lift, 0, 0, 0, 1, 0]);
};

/** Aplica `next` después de `m` (`ColorMatrix.Then`). */
export function then(m: Matrix5, next: Matrix5): Matrix5 {
  const r = new Array<number>(25);
  for (let i = 0; i < 5; i++) {
    for (let j = 0; j < 5; j++) {
      let sum = 0;
      for (let k = 0; k < 5; k++) sum += next[i * 5 + k] * m[k * 5 + j];
      r[i * 5 + j] = sum;
    }
  }
  return r;
}

/** Interpolación entre la identidad (t=0) y la matriz (t=1). */
export function lerp(m: Matrix5, t: number): Matrix5 {
  const tt = Math.min(1, Math.max(0, t));
  return m.map((v, i) => IDENTITY[i] + (v - IDENTITY[i]) * tt);
}

export function fromGrade(g: ColorGrade): Matrix5 {
  const warm = (g.temperature ?? 0) * 0.10;
  const tint = (g.tint ?? 0) * 0.06;
  const exp = g.exposure ?? 0;
  let m = mGain(g.redGain ?? 1, g.greenGain ?? 1, g.blueGain ?? 1);
  m = then(m, mGain(1 + warm, 1 - tint, 1 - warm));
  m = then(m, mOffset(tint * 0.3, 0, tint * 0.3));
  m = then(m, mSaturation(g.saturation ?? 1));
  m = then(m, mContrast(g.contrast ?? 1));
  m = then(m, mOffset(exp, exp, exp));
  m = then(m, mOffset(g.toneRed ?? 0, g.toneGreen ?? 0, g.toneBlue ?? 0));
  m = then(m, mFade(g.fade ?? 0));
  return m;
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Aplica la matriz a un color RGB 0..1. */
export function applyMatrix(m: Matrix5, r: number, g: number, b: number): [number, number, number] {
  const row = (i: number) => m[i * 5] * r + m[i * 5 + 1] * g + m[i * 5 + 2] * b + m[i * 5 + 3] + m[i * 5 + 4];
  return [clamp01(row(0)), clamp01(row(1)), clamp01(row(2))];
}

/* La muestra de color de cada película: dos colores de referencia (un cielo
 * cálido y una sombra fría) pasados por su propia gradación. Sale del mismo
 * dato que el revelado, así que no puede desentonar con él. */
function swatch(grade: ColorGrade): string {
  const m = fromGrade(grade);
  const css = ([r, g, b]: [number, number, number]) => `rgb(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)})`;
  return `linear-gradient(135deg,${css(applyMatrix(m, 0.96, 0.78, 0.5))},${css(applyMatrix(m, 0.22, 0.36, 0.58))})`;
}

export const FILMS: Film[] = FILM_DEFS.map((f) => ({
  category: 'Analógico',
  grain: 0,
  grainSize: 1,
  vignette: 0,
  lightLeak: 0,
  dateStamp: false,
  ...f,
  gradient: swatch(f.grade),
}));

/* Los carretes creados antes de unificar el catálogo guardan los ids de las
 * cinco películas antiguas de la web (y la app Android aún los usa al crear un
 * carrete compartido). Cada uno se revela con su equivalente de la app. */
export const LEGACY_FILMS: Record<string, string> = {
  desechable: 'disposable',
  cromo: 'vivid100',
  nocturna: 'flash27',
  caducado: 'expired98',
  bn: 'mono400',
};

export const DEFAULT_FILM_ID = 'original';
export const FREE_GRADIENT = 'linear-gradient(135deg,#F5C56A,#1E6FD9,#9FD98A)';

export const resolveFilmId = (id: string): string => LEGACY_FILMS[id] ?? id;
export const findFilm = (id: string): Film | undefined => FILMS.find((f) => f.id === resolveFilmId(id));
export const filmById = (id: string): Film => findFilm(id) || FILMS[0];
export const filmIndex = (id: string): number => Math.max(0, FILMS.findIndex((f) => f.id === resolveFilmId(id)));
export const lensById = (id: string): Lens => LENSES.find((l) => l.id === id) || LENSES[0];
export const styleById = (id: string): Style => STYLES.find((s) => s.id === id) || STYLES[0];

/* --------------- fecha grabada en el negativo ---------------------- *
 *  Como en la app: la fecha la imprimen las películas que la llevan
 *  (desechables y digitales), en naranja y con el formato de las cámaras,
 *  'AA MM DD. El carrete puede cambiar el formato o quitarla del todo.
 * ------------------------------------------------------------------ */
export const pad = (n: number | string): string => String(n).padStart(2, '0');
const yy = (d: Date) => String(d.getFullYear()).slice(2);

export type DateStamp = { id: string; name: string; fmt: (d: Date) => string | null };

export const DATE_STAMPS: DateStamp[] = [
  // `RecipeLook.FormatDateStamp`: 'yy MM dd
  { id: 'clasico', name: 'Clásico', fmt: (d) => `'${yy(d)} ${pad(d.getMonth() + 1)} ${pad(d.getDate())}` },
  { id: 'dia_mes', name: 'Día primero', fmt: (d) => `${pad(d.getDate())} ${pad(d.getMonth() + 1)} '${yy(d)}` },
  { id: 'barras', name: 'Con barras', fmt: (d) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}` },
  { id: 'punto', name: 'Con puntos', fmt: (d) => `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}` },
  { id: 'hora', name: 'Fecha y hora', fmt: (d) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${yy(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}` },
  { id: 'ninguno', name: 'Sin fecha', fmt: () => null },
];

/* Los formatos del fechador de la cámara libre: `DateStampFormats` de la app
 * (`ReelUs.Core/Imaging/DateStampOptions.cs`), mismos ids y mismo texto. Van
 * aparte de los de la ficha del carrete porque son una preferencia personal y
 * no una columna de la base. */
export const CAMERA_STAMPS: DateStamp[] = [
  { id: 'aa-mm-dd', name: 'Año mes día', fmt: (d) => `'${yy(d)} ${pad(d.getMonth() + 1)} ${pad(d.getDate())}` },
  { id: 'dd-mm-aa', name: 'Día mes año', fmt: (d) => `${pad(d.getDate())} ${pad(d.getMonth() + 1)} '${yy(d)}` },
  { id: 'mm-dd-aa', name: 'Mes día año', fmt: (d) => `${pad(d.getMonth() + 1)} ${pad(d.getDate())} '${yy(d)}` },
  { id: 'aa-mm-dd-hora', name: 'Año mes día y hora', fmt: (d) => `'${yy(d)} ${pad(d.getMonth() + 1)} ${pad(d.getDate())}  ${pad(d.getHours())}:${pad(d.getMinutes())}` },
  { id: 'dd-mm-aa-hora', name: 'Día mes año y hora', fmt: (d) => `${pad(d.getDate())} ${pad(d.getMonth() + 1)} '${yy(d)}  ${pad(d.getHours())}:${pad(d.getMinutes())}` },
  { id: 'hora', name: 'Solo la hora', fmt: (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}` },
];

export const stampById = (id: string): DateStamp =>
  DATE_STAMPS.find((s) => s.id === id) || CAMERA_STAMPS.find((s) => s.id === id) || DATE_STAMPS[0];

/** El texto de la fecha en el formato pedido, o `null` si el carrete no graba fecha. */
export function stampText(ts: number, id = 'clasico'): string | null {
  return stampById(id).fmt(new Date(ts));
}

/** Color de la fecha impresa (`RecipeLook.DateStampColor`). */
export const DATE_STAMP_RGB = [255, 138, 36] as const;
/** Color de la fuga de luz (`RecipeLook.LightLeakColor`). */
export const LIGHT_LEAK_RGB = [255, 104, 36] as const;
