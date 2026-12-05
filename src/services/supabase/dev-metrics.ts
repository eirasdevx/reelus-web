/* ------------------ contador de tráfico (solo en dev) ---------------- *
 *  Envuelve cada consulta para poder responder a: cuántas peticiones se
 *  lanzan al abrir una pantalla, cuáles se repiten sin motivo, cuántas filas
 *  y cuántos bytes aproximados vuelven de cada una.
 *
 *  En producción `track` devuelve la promesa tal cual: ni mide, ni registra,
 *  ni imprime nada. La rama muerta la elimina el compilador al construir.
 * --------------------------------------------------------------------- */

const ON = process.env.NODE_ENV !== 'production';

type Stat = { calls: number; bytes: number; rows: number; ms: number };

const stats = new Map<string, Stat>();
/** Última vez que se lanzó cada consulta, para cazar duplicados seguidos. */
const lastSeen = new Map<string, number>();
/** Dos consultas iguales en menos de esto casi siempre sobran. */
const DUPLICATE_WINDOW = 1200;

function sizeOf(value: unknown): { bytes: number; rows: number } {
  try {
    const rows = Array.isArray(value) ? value.length : value ? 1 : 0;
    return { bytes: JSON.stringify(value ?? null)?.length ?? 0, rows };
  } catch {
    return { bytes: 0, rows: 0 };
  }
}

function fmt(bytes: number): string {
  return bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(2)} MB`
    : bytes > 1024 ? `${(bytes / 1024).toFixed(1)} KB`
    : `${bytes} B`;
}

/* `run` devuelve PromiseLike y no Promise porque los constructores de consulta
 * de PostgREST son "thenables": se pueden esperar, pero no son promesas. */
export async function track<T>(label: string, run: () => PromiseLike<T>): Promise<T> {
  if (!ON) return run();

  const now = Date.now();
  const previous = lastSeen.get(label);
  if (previous !== undefined && now - previous < DUPLICATE_WINDOW) {
    console.warn(`[egress] duplicada: ${label} repetida a los ${now - previous} ms`);
  }
  lastSeen.set(label, now);

  const started = performance.now();
  const result = await run();
  const ms = performance.now() - started;

  const { bytes, rows } = sizeOf(result);
  const stat = stats.get(label) ?? { calls: 0, bytes: 0, rows: 0, ms: 0 };
  stats.set(label, { calls: stat.calls + 1, bytes: stat.bytes + bytes, rows: stat.rows + rows, ms: stat.ms + ms });

  console.debug(`[egress] ${label} · ${Math.round(ms)} ms · ${rows} filas · ~${fmt(bytes)}`);
  return result;
}

/** Resumen acumulado de la sesión: en la consola, `__egress()`. */
export function report(): void {
  if (!ON) return;
  const rows = [...stats.entries()]
    .sort((a, b) => b[1].bytes - a[1].bytes)
    .map(([label, s]) => ({
      consulta: label,
      llamadas: s.calls,
      filas: s.rows,
      'datos ~': fmt(s.bytes),
      'ms medios': Math.round(s.ms / s.calls),
    }));
  console.table(rows);
  console.info(`[egress] total aproximado de esta sesión: ${fmt([...stats.values()].reduce((n, s) => n + s.bytes, 0))}`);
  console.info('[egress] esto solo cuenta el JSON de la base: las imágenes del bucket van aparte, mira la pestaña Network filtrando por "storage/v1".');
}

if (ON && typeof window !== 'undefined') {
  (window as unknown as { __egress: () => void }).__egress = report;
}
