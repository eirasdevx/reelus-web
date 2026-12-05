/* ------------------------------------------------------------------ *
 *  ESTADO DEL CARRETE — una sola fuente de verdad
 *
 *  · En la fecha de revelado el carrete se cierra: no entran más fotos.
 *  · Si el álbum exige que todo el mundo aporte, quien no haya disparado
 *    conserva una prórroga para meter su foto y desbloquear el revelado.
 *  · Si el álbum pide aportar para mirar, quien no disparó ve la tira
 *    cerrada aunque el carrete esté revelado.
 *
 *  ESTO ES SOLO LA CARA VISIBLE. Quien manda de verdad es Postgres:
 *  `upload_photo()` vuelve a comprobar membresía, cierre y límite dentro de
 *  una transacción con la fila del álbum bloqueada, y la política de
 *  almacenamiento no firma una URL que `can_see_album_photos()` no autorice.
 *  Lo de aquí decide qué botones se pintan, no qué se puede hacer: dos
 *  pestañas o dos dispositivos no pueden colar un disparo de más por mucho
 *  que sus contadores de React vayan desincronizados.
 *
 *  CONTADORES. Vienen SIEMPRE del servidor (`counts` y `total`, calculados en
 *  Postgres) porque la tira de fotos se pagina: contar sobre `index` daría el
 *  número de fotos descargadas hasta ahora, no las que tiene el carrete. El
 *  respaldo sobre `index` se conserva solo para respuestas antiguas sin
 *  contadores.
 * ------------------------------------------------------------------ */

export type StatusMember = { uid: string; name: string };
export type StatusPhoto = { uid: string };

export type StatusAlbum = {
  limit: number;
  revealAt: number;
  allowIncomplete?: boolean;
  requirePhotoToView?: boolean;
  members?: StatusMember[] | null;
  index?: StatusPhoto[] | null;
  counts?: Record<string, number> | null;
  total?: number | null;
};

export type AlbumStatus = {
  counts: Record<string, number>;
  total: number;
  mine: number;
  left: number;
  datePassed: boolean;
  missing: StatusMember[];
  allowIncomplete: boolean;
  revealed: boolean;
  inGrace: boolean;
  canShoot: boolean;
  requireShot: boolean;
  canSeePhotos: boolean;
};

export function albumStatus(album: StatusAlbum, me: { uid: string }, now: number = Date.now()): AlbumStatus {
  const members = album.members || [];
  const counts: Record<string, number> = {};
  members.forEach((m) => { counts[m.uid] = 0; });

  if (album.counts) {
    for (const [uid, n] of Object.entries(album.counts)) counts[uid] = Number(n) || 0;
  } else {
    (album.index || []).forEach((p) => { counts[p.uid] = (counts[p.uid] || 0) + 1; });
  }
  const total = album.counts ? (album.total ?? 0) : (album.index || []).length;

  const mine = counts[me.uid] || 0;
  const left = album.limit - mine;
  const datePassed = now >= album.revealAt;
  const missing = members.filter((m) => !counts[m.uid]);
  const allowIncomplete = album.allowIncomplete !== false;
  const revealed = datePassed && (allowIncomplete || missing.length === 0);
  const inGrace = datePassed && !revealed && mine === 0;
  const canShoot = left > 0 && (!datePassed || inGrace);
  const requireShot = album.requirePhotoToView === true;
  const canSeePhotos = revealed && (!requireShot || mine > 0);

  return { counts, total, mine, left, datePassed, missing, allowIncomplete, revealed, inGrace, canShoot, requireShot, canSeePhotos };
}

/* ---------------------- el disparo de medianoche --------------------- *
 *  El caso: foto hecha a las 23:59, el carrete cierra a las 00:00, la
 *  conexión vuelve a las 00:03 y la cola intenta subirla.
 *
 *  DECISIÓN: se acepta, con una prórroga corta y medida por el reloj DEL
 *  SERVIDOR.
 *
 *  Por qué no rechazarla: la foto existe, el disparo se gastó y la persona
 *  hizo todo bien; perderla por no tener cobertura es exactamente el fallo que
 *  la cola offline existe para evitar.
 *
 *  Por qué no fiarse de `captured_at`: lo pone el dispositivo y se puede
 *  cambiar con dos toques en los ajustes del móvil. Si bastara con declarar una
 *  hora anterior, el cierre del carrete no significaría nada.
 *
 *  El acuerdo: Postgres acepta una subida posterior al cierre solo si (a) el
 *  servidor ve que han pasado menos de LATE_UPLOAD_GRACE_MS desde `reveal_at`,
 *  y (b) el `captured_at` declarado es anterior a `reveal_at`. La primera
 *  condición la controla el servidor y acota el abuso a esa ventana; la segunda
 *  es solo coherencia. Pasada la ventana no entra nada, se declare lo que se
 *  declare.
 *
 *  Este valor está DUPLICADO en `upload_photo()` (supabase/schema.sql). El de
 *  aquí solo decide el mensaje que se le enseña a quien tiene fotos en cola;
 *  el que decide de verdad es el de Postgres.
 * -------------------------------------------------------------------- */
export const LATE_UPLOAD_GRACE_MS = 15 * 60_000;

/**
 * ¿Tiene sentido seguir reintentando esta foto pendiente, o el carrete ya
 * cerró hace tanto que el servidor la va a rechazar seguro?
 */
export function lateUploadStillAccepted(album: { revealAt: number }, capturedAt: number, now: number = Date.now()): boolean {
  if (now < album.revealAt) return true;
  return capturedAt < album.revealAt && now - album.revealAt < LATE_UPLOAD_GRACE_MS;
}
