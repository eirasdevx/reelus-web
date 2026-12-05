export type Identity = { uid: string; name: string };
export type Member = { uid: string; name: string; at: number };
/**
 * Una foto de la tira.
 *
 * · `at` es cuando la ACEPTÓ el servidor (`created_at`): es lo que ordena la
 *   tira y lo que numera los fotogramas, y no lo puede tocar el dispositivo.
 * · `capturedAt` es cuando se DISPARÓ, según el móvil. Es lo que se graba en
 *   la esquina de la foto. Con una foto que estuvo en cola sin cobertura, las
 *   dos fechas pueden estar horas separadas.
 * · `captureId` es el identificador que generó el cliente antes de intentar
 *   subirla y que sobrevive a todos los reintentos: es lo que impide que un
 *   reintento cree una foto duplicada.
 */
export type PhotoEntry = { id: string; uid: string; name: string; at: number; capturedAt: number; film: string; storagePath: string; captureId: string };
/** Cámara con la que se abre el visor: trasera, frontal o a elección. Voltear
 *  siempre se puede; esto solo decide el objetivo de partida. */
export type CameraMode = 'trasera' | 'frontal' | 'libre';
/**
 * Un carrete, en dos grados de detalle.
 *
 * · La lista de inicio solo pinta contadores, así que llega con `counts`
 *   (uid → disparos) y `total` ya calculados en Postgres, e `index` vacío.
 *   Bajar una fila por cada foto de cada carrete para escribir "12 disparos"
 *   era la consulta más cara de la app.
 * · La ficha de un carrete abierto trae ADEMÁS la primera página de `index`.
 *   `index` es siempre un PREFIJO de la tira (fotogramas 1..n en orden de
 *   llegada), nunca la tira entera: un carrete de trescientas fotos se abre
 *   con las primeras cuarenta y va pidiendo más al llegar al final.
 *   `total` sigue siendo el número REAL de fotos del carrete, venga de donde
 *   venga, para que los contadores no dependan de cuánto se haya descargado.
 *
 * `deletedAt` marca los carretes eliminados: la fila sigue ahí un tiempo para
 * poder avisar a quien estaba dentro, pero sus fotos ya no existen.
 */
export type Album = { id: string; code: string; name: string; description: string; revealAt: number; limit: number; film: string; allowIncomplete: boolean; requirePhotoToView: boolean; dateStamp: string; camera: CameraMode; ownerUid: string; ownerName: string; createdAt: number; deletedAt: number | null; cover: string | null; coverPath: string | null; index: PhotoEntry[]; counts: Record<string, number> | null; total: number; members: Member[] };
export type AlbumSettings = { name: string; description: string; revealAt: number; limit: number; film: string; allowIncomplete: boolean; requirePhotoToView: boolean; dateStamp: string; camera: CameraMode };
