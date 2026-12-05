/* ------------------------------------------------------------------ *
 *  PREFERENCIAS DEL DISPOSITIVO — `SettingsService` de la app móvil
 *
 *  Lo que no es de la cuenta sino de este dispositivo: cuándo imprime la
 *  fecha la cámara libre y con qué formato, si se guarda el original sin
 *  revelar y si se entra sin cuenta. Nada de esto es sensible; las
 *  credenciales nunca pasan por aquí.
 * ------------------------------------------------------------------ */

import { CAMERA_STAMPS } from '@/features/films/films';

/** "carrete": lo decide la película · "siempre" · "nunca". Mismos ids que la app. */
export type StampMode = 'carrete' | 'siempre' | 'nunca';

export type StampPrefs = { mode: StampMode; format: string };

export const STAMP_MODES: { id: StampMode; name: string; hint: string }[] = [
  { id: 'carrete', name: 'Carrete', hint: 'Solo si la película lleva fecha' },
  { id: 'siempre', name: 'Sí', hint: 'En todas las fotos' },
  { id: 'nunca', name: 'No', hint: 'Sin fecha' },
];

const STAMP_KEY = 'reelus:fechador';
const ORIGINALS_KEY = 'reelus:originales';
const GUEST_KEY = 'reelus:sin-cuenta';

const DEFAULT_STAMP: StampPrefs = { mode: 'carrete', format: CAMERA_STAMPS[0].id };

function read(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

function write(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch { /* modo privado: la preferencia dura lo que la pestaña */ }
}

/** Valores desconocidos o manipulados vuelven a "según carrete" y al formato clásico. */
export function readStampPrefs(): StampPrefs {
  try {
    const raw = JSON.parse(read(STAMP_KEY) || 'null') as Partial<StampPrefs> | null;
    if (!raw) return DEFAULT_STAMP;
    const mode = STAMP_MODES.some((m) => m.id === raw.mode) ? raw.mode as StampMode : DEFAULT_STAMP.mode;
    const format = CAMERA_STAMPS.some((f) => f.id === raw.format) ? raw.format as string : DEFAULT_STAMP.format;
    return { mode, format };
  } catch {
    return DEFAULT_STAMP;
  }
}

export function saveStampPrefs(prefs: StampPrefs): void {
  write(STAMP_KEY, JSON.stringify(prefs));
}

/**
 * Cómo se traduce la preferencia a las opciones del revelado y del visor:
 * el formato, si hay que imprimirla aunque la película no la lleve, y si no
 * hay que imprimirla en ningún caso.
 */
export function stampOptions(prefs: StampPrefs): { stamp: string; forceStamp: boolean; noStamp: boolean } {
  return { stamp: prefs.format, forceStamp: prefs.mode === 'siempre', noStamp: prefs.mode === 'nunca' };
}

/** Guardar también la foto sin revelar ("Conservar originales" en Perfil). Apagado por defecto. */
export const readKeepOriginals = (): boolean => read(ORIGINALS_KEY) === '1';
export const saveKeepOriginals = (on: boolean): void => write(ORIGINALS_KEY, on ? '1' : null);

/** Quien eligió usar la cámara sin cuenta: se recuerda para la próxima vez que abra la app. */
export const readGuest = (): boolean => read(GUEST_KEY) === '1';
export const saveGuest = (on: boolean): void => write(GUEST_KEY, on ? '1' : null);
