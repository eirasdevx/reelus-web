/* ------------- cuánto le queda de vida a una URL firmada -------------- *
 *  Módulo puro: entra una URL firmada y sale hasta cuándo se puede reutilizar,
 *  medido con el reloj del dispositivo.
 *
 *  EL PROBLEMA DEL RELOJ. La caché de firmas guardaba `Date.now() + ttl`. Si el
 *  móvil tiene la hora ADELANTADA, tira firmas que aún servían (solo cuesta
 *  volver a firmar). Si la tiene ATRASADA —lo habitual cuando se ha quedado sin
 *  batería y arranca con la hora de fábrica—, da por vivas firmas que el
 *  servidor ya rechaza: el <img> falla, y sin nadie que lo reintente la foto se
 *  queda rota para siempre en ese dispositivo.
 *
 *  LA SOLUCIÓN. El token de la firma es un JWT y lleva dentro `iat` y `exp`,
 *  los dos puestos por el servidor. Su DIFERENCIA es la vida real de la firma
 *  en segundos, y esa no depende de la hora de nadie. Se cuenta desde el
 *  instante en que se pidió, así que un reloj mal puesto deja de importar: solo
 *  importaría que el dispositivo midiera mal el paso del tiempo.
 *
 *  Si el token no se puede leer —formato distinto, firma de otro tipo— se cae
 *  al TTL pedido, que es lo que se hacía antes.
 * --------------------------------------------------------------------- */

/** No se reutiliza una firma a punto de caducar: la descarga podría empezar
 *  con la firma viva y terminar con ella muerta. */
export const SIGNATURE_MARGIN_MS = 5 * 60_000;

/** Una vida declarada fuera de este rango es un token que no entendemos. */
const MIN_LIFETIME_S = 30;
const MAX_LIFETIME_S = 7 * 24 * 3600;

function decodeBase64Url(value: string): string | null {
  try {
    const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
    return atob(padded);
  } catch { return null; }
}

/**
 * Los segundos que el SERVIDOR dice que dura esta firma, o `null` si el token
 * no se deja leer.
 */
export function signatureLifetimeSeconds(signedUrl: string): number | null {
  const token = extractToken(signedUrl);
  if (!token) return null;
  const payload = token.split('.')[1];
  if (!payload) return null;
  const json = decodeBase64Url(payload);
  if (!json) return null;
  try {
    const claims = JSON.parse(json) as { iat?: unknown; exp?: unknown };
    const iat = Number(claims.iat);
    const exp = Number(claims.exp);
    if (!Number.isFinite(iat) || !Number.isFinite(exp)) return null;
    const lifetime = exp - iat;
    if (lifetime < MIN_LIFETIME_S || lifetime > MAX_LIFETIME_S) return null;
    return lifetime;
  } catch { return null; }
}

function extractToken(signedUrl: string): string | null {
  // Sin `new URL()`: la ruta base puede ser relativa en algún entorno de prueba
  // y aquí solo hace falta un parámetro de la query.
  const query = signedUrl.split('?')[1];
  if (!query) return null;
  for (const pair of query.split('&')) {
    const [key, value] = pair.split('=');
    if (key === 'token' && value) return decodeURIComponent(value);
  }
  return null;
}

/**
 * Hasta cuándo se puede reutilizar la firma, en milisegundos del reloj DEL
 * DISPOSITIVO. `deviceNow` es el instante en que se obtuvo.
 */
export function signatureExpiry(signedUrl: string, fallbackTtlSeconds: number, deviceNow: number): number {
  const lifetime = signatureLifetimeSeconds(signedUrl) ?? fallbackTtlSeconds;
  return deviceNow + lifetime * 1000;
}

/** ¿Sigue viva, con el margen de seguridad puesto? */
export function signatureAlive(until: number, deviceNow: number): boolean {
  return until - deviceNow > SIGNATURE_MARGIN_MS;
}
