/* ------------------------------------------------------------------ *
 *  PALETA — un solo juego de nombres, dos revelados
 *
 *  Los valores no están aquí sino en `globals.css`: en claro son los de la
 *  cámara desechable (blanco, amarillo, rojo y negro) y en oscuro los del
 *  laboratorio de siempre. Así los componentes escriben `C.yellow` sin
 *  preguntarse en qué modo están, y el tema cambia sin volver a renderizar nada.
 *
 *  Ojo con el amarillo: `yellow` es relleno (botones, bordes activos, con
 *  `onYellow` encima) y `yellowInk` es el mismo acento pero escrito, que en
 *  claro tiene que oscurecerse para leerse sobre el blanco.
 * ------------------------------------------------------------------ */
export const C = {
  bg: 'var(--c-bg)',
  panel: 'var(--c-panel)',
  card: 'var(--c-card)',
  line: 'var(--c-line)',
  lineSoft: 'var(--c-line-soft)',
  ink: 'var(--c-ink)',
  muted: 'var(--c-muted)',
  yellow: 'var(--c-yellow)',
  yellowInk: 'var(--c-yellow-ink)',
  onYellow: 'var(--c-on-yellow)',
  amber: 'var(--c-amber)',
  orange: 'var(--c-orange)',
  red: 'var(--c-red)',
  /* El rojo DE LA BANDA, que no es el rojo de "algo va mal". Coinciden en
   * claro por pura casualidad histórica: si mañana el error se vuelve granate,
   * la banda de la caja no tiene por qué seguirlo. */
  brandRed: 'var(--c-brand-red)',
  tintYellow: 'var(--c-tint-yellow)',
  tintAmber: 'var(--c-tint-amber)',
  tintRed: 'var(--c-tint-red)',
  tintMuted: 'var(--c-tint-muted)',
  glowYellow: 'var(--c-glow-yellow)',
  redSoft: 'var(--c-red-soft)',
  amberGhost: 'var(--c-amber-ghost)',
  sprocket: 'var(--c-sprocket)',
  shutterOff: 'var(--c-shutter-off)',
  shadow: 'var(--c-shadow)',
  shadowLift: 'var(--c-shadow-lift)',
} as const;

/* Sobre una foto siempre manda el negro, tanto en claro como en oscuro: la
 * mesa de luz y el visor no cambian de tema. */
export const SCRIM = 'rgba(8,6,5,0.96)';
export const OVER_PHOTO = 'rgba(19,16,16,0.72)';

/* EL VISOR TAMPOCO CAMBIA DE TEMA, y por eso tiene su propio juego de colores.
 *
 * Los tokens de `C` viven en dos revelados —blanco en claro, laboratorio en
 * oscuro—, pero la pantalla de disparo es el interior de una cámara: negra,
 * con el fotograma como única fuente de luz. Con `C` puesto, en tema claro la
 * mitad de los mandos salía en gris oscuro sobre negro y no se leía nada.
 * Estos valores son los del laboratorio, fijos, y solo se usan aquí. */
export const VISOR = {
  bg: '#0C0A09',
  chrome: '#151110',
  ink: '#EDE2CE',
  muted: '#8B7F72',
  line: 'rgba(237,226,206,0.16)',
  yellow: '#F2B705',
  amber: '#E08A1E',
  orange: '#FF8A1F',
  red: '#D0342C',
  redSoft: 'rgba(208,52,44,0.45)',
  glowYellow: 'rgba(242,183,5,0.35)',
  off: '#4A2320',
} as const;

export const MONO = "'SF Mono', 'Roboto Mono', 'Courier New', monospace";
export const DISPLAY = "'Arial Black', 'Helvetica Neue', Impact, sans-serif";

/* ------------------------------ tema ------------------------------- *
 *  'auto' sigue al sistema; 'claro' y 'oscuro' lo fuerzan con data-theme,
 *  que es lo que miran los selectores de globals.css. El valor se guarda para
 *  la próxima visita y el script de layout.tsx lo aplica antes de pintar.
 * ------------------------------------------------------------------- */
export const THEMES = [
  { id: 'auto', name: 'Automático', hint: 'Sigue al sistema' },
  { id: 'claro', name: 'Claro', hint: 'La desechable' },
  { id: 'oscuro', name: 'Oscuro', hint: 'Laboratorio' },
] as const;

export function applyTheme(id: string): void {
  const root = document.documentElement;
  if (id === 'claro') root.dataset.theme = 'light';
  else if (id === 'oscuro') root.dataset.theme = 'dark';
  else delete root.dataset.theme;
}

export function readTheme(): string {
  try { return localStorage.getItem('dc:theme') || 'auto'; } catch { return 'auto'; }
}

export function saveTheme(id: string): void {
  applyTheme(id);
  try { localStorage.setItem('dc:theme', id); } catch { /* modo privado: al menos vale para esta sesión */ }
}
