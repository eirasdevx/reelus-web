/* --------------------- métricas de consumo del cliente ---------------- *
 *  La pregunta que hay que poder responder es una: ¿cuánto pesa de media una
 *  fotografía, y cuánto su miniatura? De ahí sale si WebP está ahorrando lo
 *  que promete y cuánto Egress genera cada disparo.
 *
 *  Se acumulan contadores diminutos en localStorage —unos pocos números, no
 *  una fila por foto— y se leen desde la consola con `__revemetrics()`. No hay
 *  infraestructura detrás a propósito: medir el ahorro no debería costar una
 *  tabla nueva ni una petición por disparo.
 * --------------------------------------------------------------------- */

const KEY = 'carretazo:metricas:v1';

export type Metrics = {
  /** Fotografías cuya fila ya existe en la base. */
  uploaded: number;
  /** Bytes sumados de las fotografías subidas, por formato. */
  photoBytes: number;
  photoBytesWebp: number;
  photoCountWebp: number;
  photoBytesJpeg: number;
  photoCountJpeg: number;
  /** Bytes sumados de las miniaturas subidas. */
  thumbBytes: number;
  thumbCount: number;
  /** Intentos de subida que terminaron en error (incluye reintentos). */
  failed: number;
  /** Reintentos lanzados desde la cola. */
  retries: number;
};

const EMPTY: Metrics = {
  uploaded: 0,
  photoBytes: 0, photoBytesWebp: 0, photoCountWebp: 0, photoBytesJpeg: 0, photoCountJpeg: 0,
  thumbBytes: 0, thumbCount: 0, failed: 0, retries: 0,
};

function store(): Storage | null {
  try { return typeof window === 'undefined' ? null : window.localStorage; } catch { return null; }
}

export function readMetrics(): Metrics {
  const raw = store()?.getItem(KEY);
  if (!raw) return { ...EMPTY };
  try {
    const saved = JSON.parse(raw) as Partial<Metrics>;
    const merged = { ...EMPTY };
    for (const key of Object.keys(EMPTY) as (keyof Metrics)[]) {
      const value = saved[key];
      if (typeof value === 'number' && Number.isFinite(value)) merged[key] = value;
    }
    return merged;
  } catch { return { ...EMPTY }; }
}

function write(next: Metrics): void {
  try { store()?.setItem(KEY, JSON.stringify(next)); } catch { /* sin sitio: se pierde la métrica, no el disparo */ }
}

function bump(change: (m: Metrics) => void): void {
  const current = readMetrics();
  change(current);
  write(current);
}

/** Una fotografía que ya tiene fila en la base. `ext` distingue el formato. */
export function recordUpload(photoBytes: number, thumbBytes: number, ext: string): void {
  bump((m) => {
    m.uploaded += 1;
    m.photoBytes += photoBytes;
    if (ext === 'webp') { m.photoBytesWebp += photoBytes; m.photoCountWebp += 1; }
    else { m.photoBytesJpeg += photoBytes; m.photoCountJpeg += 1; }
    if (thumbBytes > 0) { m.thumbBytes += thumbBytes; m.thumbCount += 1; }
  });
}

export function recordFailure(): void { bump((m) => { m.failed += 1; }); }
export function recordRetry(): void { bump((m) => { m.retries += 1; }); }

const kb = (n: number) => `${Math.round(n / 1024)} KB`;
const avg = (total: number, n: number) => (n > 0 ? kb(total / n) : '—');

/** Resumen legible. `pending` lo aporta quien llama: vive en IndexedDB. */
export function metricsReport(pending = 0): Record<string, string | number> {
  const m = readMetrics();
  return {
    'fotos subidas': m.uploaded,
    'peso medio foto': avg(m.photoBytes, m.uploaded),
    'peso medio foto (webp)': avg(m.photoBytesWebp, m.photoCountWebp),
    'peso medio foto (jpeg)': avg(m.photoBytesJpeg, m.photoCountJpeg),
    'peso medio miniatura': avg(m.thumbBytes, m.thumbCount),
    'uploads fallidos': m.failed,
    reintentos: m.retries,
    'fotos pendientes': pending,
  };
}

if (typeof window !== 'undefined') {
  (window as unknown as { __revemetrics: (pending?: number) => void }).__revemetrics = (pending = 0) => {
    console.table(metricsReport(pending));
  };
}
