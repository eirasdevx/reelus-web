'use client';

/* ---------------------------- el visor vivo -------------------------- *
 *  Pedir la cámara, sostener la pista de vídeo y —sobre todo— SOLTARLA.
 *
 *  Una pista de vídeo que se queda abierta mantiene el sensor encendido, el
 *  piloto de la cámara encendido y la batería bajando, aunque la pantalla que
 *  la pidió ya no exista. Aquí se cierra en los cuatro casos: al desmontar, al
 *  voltear el objetivo, al fallar el arranque y al irse la pestaña a segundo
 *  plano; y la linterna se apaga ANTES de soltar la pista, porque soltarla con
 *  la linterna encendida la deja encendida en bastantes terminales.
 *
 *  Y se pide la pista CON LA FORMA DEL TERMINAL: con el móvil de pie se piden
 *  1080×1440 y con el móvil tumbado 1440×1080. Donde el navegador hace caso,
 *  entrega los fotogramas ya girados y todo lo demás —visor, canvas, archivo—
 *  se limita a respetarlo.
 *
 *  Y AQUÍ VIVE TAMBIÉN EL ZOOM DE LA PISTA: qué sabe acercar (`zoomCaps`) y a
 *  cuánto se le pone (`applyZoom`). El reparto entre pista y recorte no se
 *  decide aquí, se decide en `zoom.ts`, que es puro y se puede probar.
 *
 *  PERO NO SIEMPRE HACE CASO, y por eso esto no es la última palabra sobre la
 *  orientación de la foto: la constraint es `ideal`, y un buen número de
 *  terminales devuelven su 4:3 apaisado se ponga el móvil como se ponga. Quien
 *  cierra esa puerta es el visor, que recorta el fotograma a la forma que le
 *  toca a la postura (`uprightAspect` en `frame-geometry`) y enseña alrededor,
 *  atenuado, lo que se queda fuera. Aquí se pide bien; allí se garantiza.
 *
 *  Y HAY UN CASO EN QUE PEDIR BIEN ES PEDIR DEL REVÉS: SAFARI. WebKit atiende
 *  los lados sobre el fotograma sin girar del sensor y gira DESPUÉS según la
 *  postura, así que con el móvil de pie pedirle 1080×1440 acaba entregando su
 *  4:3 TUMBADO —de ahí que en iPhone el visor saliera pequeño en medio de una
 *  franja negra y en Android llenara la pantalla—. La cura no es mirar el
 *  `userAgent`: se mide lo que llega y, si no cuadra con la postura, se vuelve
 *  a pedir con los lados cambiados y se comprueba (`alignToPosture`). Donde eso
 *  no arregla nada —cámaras que solo saben ver tumbadas— se deshace y sigue
 *  mandando el visor.
 * --------------------------------------------------------------------- */

import { useCallback, useEffect, useRef, useState } from 'react';
import { logEvent } from '@/services/observability/log';
import { longAspect } from './diagnostics';
import type { ZoomCaps } from './zoom';
import type { Orientation } from './use-orientation';

export type CameraStatus = 'starting' | 'live' | 'denied';
export type Facing = 'user' | 'environment';

/** La forma que se supone al visor hasta que la pista dice la suya. Solo se ve
 *  durante el arranque, con el fotograma todavía en negro. */
export const FALLBACK_ASPECT = 3 / 4;

/* Los dos lados del fotograma que se pide. 4:3 y no 16:9 porque en casi todos
 * los móviles el sensor es 4:3 y los modos 16:9 salen de recortarle franjas:
 * pedir 4:3 es pedir la cámara ENTERA. */
const LADO_LARGO = 1440;
const LADO_CORTO = 1080;

/**
 * El fotograma que se pide para cada postura del terminal. Son `ideal`, no
 * `exact`: donde esa forma no exista llega la que haya y el visor se adapta.
 *
 * Y va también `aspectRatio`, que no es repetir lo mismo con otras palabras: hay
 * terminales que atienden los lados por separado —y entonces devuelven su 4:3
 * apaisado, que es el que "más se parece"— y en cambio sí entienden que lo que
 * se pide es un fotograma DE PIE. Donde se atiende, la pista llega ya con la
 * forma de la postura, no hay que recortarle nada y la foto sale con TODO lo
 * que ve el sensor, que es lo que hace la cámara del sistema. Donde no, se
 * recibe lo que haya y el recorte del visor sigue cuadrando visor y foto.
 *
 * `invertida` PIDE LA POSTURA CONTRARIA, y no es una rareza: es lo que hace falta
 * en Safari. WebKit atiende los lados sobre el fotograma SIN GIRAR del sensor y
 * gira DESPUÉS, según cómo esté puesto el terminal; así que con el móvil de pie,
 * pedirle 1080×1440 es pedirle un fotograma de pie que él vuelve a girar, y lo
 * que llega es su 4:3 TUMBADO. Pedirle 1440×1080 —la postura contraria— es lo
 * que devuelve el fotograma de pie. Quién lo necesita no se adivina por el
 * navegador: se comprueba midiendo lo que llega (`alignToPosture`).
 */
function framing(orientation: Orientation, invertida = false): MediaTrackConstraints {
  const dePie = invertida ? orientation === 'landscape' : orientation === 'portrait';
  const forma = dePie
    ? { width: { ideal: LADO_CORTO }, height: { ideal: LADO_LARGO }, aspectRatio: { ideal: LADO_CORTO / LADO_LARGO } }
    : { width: { ideal: LADO_LARGO }, height: { ideal: LADO_CORTO }, aspectRatio: { ideal: LADO_LARGO / LADO_CORTO } };
  /* Y LA CLÁUSULA QUE IMPIDE QUE TODO LO ANTERIOR SE CUMPLA RECORTANDO.
   *
   * Chrome sabe cumplir unos lados y una forma de dos maneras: eligiendo un
   * modo nativo del sensor, o cogiendo el que tenga y RECORTÁNDOLE franjas por
   * el centro (`resizeMode: crop-and-scale`). Las dos entregan un fotograma con
   * la forma pedida; la segunda entrega además menos campo, y ese campo ya no
   * vuelve: llega a la app un fotograma que YA viene acercado, y el visor no
   * tiene manera de notarlo porque la forma cuadra.
   *
   * `none` es pedir el modo nativo tal cual. Donde no exista uno con la forma
   * pedida, el navegador entrega el que más se le parezca ENTERO —típicamente
   * su 4:3 tumbado— y de cuadrar la foto se encarga el visor, que recorta a la
   * vista y sin perder campo por el camino. Va como `ideal` porque es una
   * extensión: donde no se conoce, se ignora. */
  return { ...forma, resizeMode: { ideal: 'none' } } as ResizeConstraint as MediaTrackConstraints;
}

/* Ni `torch` ni `zoom` están en los tipos estándar de MediaTrackConstraints:
 * son extensiones que solo exponen algunos navegadores (Chrome en Android,
 * sobre todo). Se pasan igual, porque donde no existen simplemente fallan: el
 * flash cae al fogonazo de pantalla y el zoom al recorte. */
type TorchConstraint = { advanced: { torch: boolean }[] };
/* `resizeMode` tampoco está en los tipos, y es la que evita que el navegador
 * recorte el sensor para cumplir la forma que se le pide. */
type ResizeConstraint = MediaTrackConstraints & { resizeMode: { ideal: string } };
type ZoomConstraint = { advanced: { zoom: number }[] };

/* ------------- la postura del fotograma, comprobada de verdad ---------- */

/** Lo aprendido sobre ESTE navegador: si para un objetivo y una postura hay que
 *  pedirle el fotograma del revés. Vive fuera del hook para no volver a
 *  averiguarlo cada vez que se abre el visor, y va por postura porque el giro
 *  que aplica WebKit depende de cómo esté puesto el terminal: lo que hace falta
 *  de pie no tiene por qué hacer falta tumbado. */
const alReves = new Map<string, boolean>();
const posturaKey = (facing: Facing, orientation: Orientation) => `${facing}:${orientation}`;

/** ¿El fotograma que está llegando tiene ya la forma de la postura? */
function matchesPosture(video: HTMLVideoElement, orientation: Orientation): boolean {
  const { videoWidth: w, videoHeight: h } = video;
  if (!(w > 0) || !(h > 0)) return false;
  return orientation === 'portrait' ? h >= w : w >= h;
}

/** Espera a que el <video> entregue un fotograma de otras medidas, o se rinde.
 *  `applyConstraints` resuelve antes de que la captura esté reconfigurada, así
 *  que preguntarle a `videoWidth` justo después contesta lo de antes. */
function settleFrame(video: HTMLVideoElement, w: number, h: number, ms = 900): Promise<void> {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const mirar = () => {
      if (video.videoWidth !== w || video.videoHeight !== h || Date.now() - t0 >= ms) return resolve();
      setTimeout(mirar, 60);
    };
    setTimeout(mirar, 60);
  });
}

/**
 * QUE EL FOTOGRAMA LLEGUE CON LA FORMA DE LA POSTURA, PIDIÉNDOLO DEL REVÉS SI
 * HACE FALTA. Es lo que iguala Safari con Chrome.
 *
 * En Chrome la pista ya llega de pie con el móvil de pie: aquí no se toca nada.
 * En Safari llega tumbada —WebKit gira DESPUÉS de atender los lados, ver
 * `framing`— y el visor tenía que recortarle una ventana vertical, que es esa
 * foto pequeña en mitad de una franja negra. Así que cuando la forma no cuadra
 * con la postura se le pide la contraria y SE MIDE lo que llega: si ahora sí
 * cuadra, se apunta para este objetivo y esta postura; si no, se deshace y se
 * sigue con el fotograma de siempre, que el visor ya sabe cuadrar.
 *
 * Se comprueba en vez de mirar el navegador porque el `userAgent` no distingue
 * las versiones de WebKit que ya giran de las que no, y porque un terminal que
 * de verdad solo sabe ver tumbado tiene que acabar igual en los dos casos.
 */
async function alignToPosture(
  video: HTMLVideoElement, track: MediaStreamTrack, facing: Facing, orientation: Orientation,
): Promise<void> {
  // Sin medidas todavía no hay nada que comparar: el <video> acaba de arrancar.
  if (!(video.videoWidth > 0)) await settleFrame(video, 0, 0, 600);
  if (!(video.videoWidth > 0)) return;

  const key = posturaKey(facing, orientation);
  if (alReves.has(key)) return;
  if (matchesPosture(video, orientation)) { alReves.set(key, false); return; }

  const { videoWidth: w, videoHeight: h } = video;
  try { await track.applyConstraints(framing(orientation, true)); }
  catch { alReves.set(key, false); return; }
  await settleFrame(video, w, h);

  if (matchesPosture(video, orientation)) { alReves.set(key, true); return; }
  // No era eso: esta cámara solo sabe ver tumbada. Se devuelve la petición
  // buena y el visor recorta la ventana como hasta ahora.
  alReves.set(key, false);
  try { await track.applyConstraints(framing(orientation, false)); } catch { /* se sigue con lo que haya */ }
}

export function trackSupportsTorch(track: MediaStreamTrack | null): boolean {
  try { return !!(track?.getCapabilities?.() as { torch?: boolean } | undefined)?.torch; } catch { return false; }
}

export async function setTorch(track: MediaStreamTrack | null, on: boolean): Promise<boolean> {
  if (!track) return false;
  try {
    await track.applyConstraints({ advanced: [{ torch: on }] } as TorchConstraint as unknown as MediaTrackConstraints);
    return true;
  } catch { return false; }
}

/** Lo que la pista dice saber acercar, o `null` si no lo expone. */
export function trackZoomCaps(track: MediaStreamTrack | null): ZoomCaps {
  try {
    const z = (track?.getCapabilities?.() as { zoom?: { min?: number; max?: number; step?: number } } | undefined)?.zoom;
    if (!z || !(z.min! >= 0) || !(z.max! > 0) || !(z.max! > z.min!)) return null;
    return { min: z.min!, max: z.max!, step: z.step };
  } catch { return null; }
}

/** Le pide a la pista ese aumento. Devuelve si lo ha cogido. */
export async function setZoom(track: MediaStreamTrack | null, value: number): Promise<boolean> {
  if (!track || !(value > 0)) return false;
  try {
    await track.applyConstraints({ advanced: [{ zoom: value }] } as ZoomConstraint as unknown as MediaTrackConstraints);
    return true;
  } catch { return false; }
}

export function useCamera(facing: Facing, orientation: Orientation) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const trackRef = useRef<MediaStreamTrack | null>(null);
  const [status, setStatus] = useState<CameraStatus>('starting');
  const [torchable, setTorchable] = useState(false);
  /** La forma REAL del fotograma que está llegando. El visor se ajusta a ella,
   *  que es lo que hace que no se recorte nada: la ventana se adapta a la
   *  cámara y no la cámara a la ventana. */
  const [frameAspect, setFrameAspect] = useState(FALLBACK_ASPECT);
  /** Sube uno cada vez que hay que volver a pedir la pista. */
  const [generation, setGeneration] = useState(0);
  /** Lo que esta pista sabe acercar por su cuenta. Se relee con cada pista:
   *  la trasera y la frontal no tienen por qué coincidir. */
  const [zoomCaps, setZoomCaps] = useState<ZoomCaps>(null);
  /** El aumento que se le ha pedido a la pista, para poder REPONERLO.
   *  `applyConstraints` sustituye el juego de restricciones entero, así que
   *  reconfigurar la pista al girar el móvil devolvía el zoom a 1×. */
  const zoomRef = useRef<number | null>(null);

  /* La orientación entra por referencia y NO por dependencia del efecto que
   * pide la cámara: girar el móvil tiene que reajustar la pista que ya está
   * viva, no soltarla y pedir otra —eso apaga el visor medio segundo y en
   * algunos terminales vuelve a pedir permiso—. */
  const orientationRef = useRef(orientation);
  /** Con qué postura se pidió la pista que está viva ahora mismo. */
  const appliedRef = useRef<Orientation | null>(null);
  /* Este efecto va DELANTE del que pide la cámara a propósito: si en el mismo
   * commit cambian objetivo y postura, la referencia ya está al día cuando se
   * arma la petición. */
  useEffect(() => { orientationRef.current = orientation; }, [orientation]);

  /** Mide el fotograma que está llegando. Se llama al arrancar y cada vez que
   *  el propio vídeo avisa de que ha cambiado de tamaño: al girar el terminal,
   *  la pista intercambia ancho y alto y el visor tiene que girar con ella. */
  const readFrameAspect = useCallback(() => {
    const video = videoRef.current;
    if (video?.videoWidth && video.videoHeight) {
      const next = video.videoWidth / video.videoHeight;
      setFrameAspect((prev) => (Math.abs(prev - next) < 0.001 ? prev : next));
    }
  }, []);

  /* El <video> avisa por su cuenta: `loadedmetadata` cuando por fin sabe cuánto
   * mide la pista, `resize` cuando esa medida cambia sobre la marcha. Este
   * segundo es el que cuenta al girar el móvil. */
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.addEventListener('loadedmetadata', readFrameAspect);
    video.addEventListener('resize', readFrameAspect);
    return () => {
      video.removeEventListener('loadedmetadata', readFrameAspect);
      video.removeEventListener('resize', readFrameAspect);
    };
  }, [readFrameAspect]);

  /** Le pide a la pista ese aumento y se acuerda de él. `null` = no hay nada
   *  que pedirle, el zoom lo está poniendo el recorte. */
  const applyZoom = useCallback(async (value: number | null) => {
    zoomRef.current = value;
    if (value == null) return false;
    return setZoom(trackRef.current, value);
  }, []);

  /** Suelta todo. Es idempotente: llamarla dos veces no rompe nada. */
  const release = useCallback(() => {
    void setTorch(trackRef.current, false);
    trackRef.current = null;
    const stream = streamRef.current;
    streamRef.current = null;
    if (stream) stream.getTracks().forEach((t) => t.stop());
    const video = videoRef.current;
    if (video) { video.pause(); video.srcObject = null; }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const postura = orientationRef.current;
      try {
        // `ideal` y no `exact`: en un portátil con una sola cámara, exact falla
        // con OverconstrainedError y el visor se quedaría en negro.
        // Y del revés desde el primer momento donde ya se sabe que hace falta:
        // así no hay que reconfigurar la pista recién abierta.
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facing },
            ...framing(postura, alReves.get(posturaKey(facing, postura)) === true),
          },
          audio: false,
        });
        if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return; }
        streamRef.current = stream;
        appliedRef.current = postura;
        const [track] = stream.getVideoTracks();
        trackRef.current = track || null;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
          readFrameAspect();
        }
        if (cancelled) { release(); return; }
        // getCapabilities() no rellena torch ni zoom hasta que la pista está
        // arrancada. En la frontal no hay linterna, así que el flash cae al
        // fogonazo de pantalla.
        setTorchable(trackSupportsTorch(track));
        const caps = trackZoomCaps(track);
        setZoomCaps(caps);
        setStatus('live');

        /* Y AQUÍ SE COMPRUEBA LA POSTURA DEL FOTOGRAMA, con el visor ya vivo
         * para no retrasar la imagen: donde llegue tumbado con el móvil de pie
         * —Safari— se vuelve a pedir del revés y el visor pasa a llenar el
         * hueco, como en Chrome. La primera vez cuesta una reconfiguración de
         * la pista; a partir de ahí queda apuntado. */
        if (videoRef.current && track) {
          await alignToPosture(videoRef.current, track, facing, postura);
          if (cancelled) return;
          readFrameAspect();
        }

        /* QUÉ FOTOGRAMA ENTREGA DE VERDAD ESTE TERMINAL, que es lo único que
         * explica por qué en unos el visor sale igual que la cámara del sistema
         * y en otros hay que recortarle una forma. Se mira con `__revelog()`:
         * `pedido` es lo que se pidió y `forma` lo que ha llegado. */
        const s = track?.getSettings?.() as { width?: number; height?: number; resizeMode?: string } | undefined;
        /* Y CUÁNTO SABE DAR, que es lo único que delata un recorte del propio
         * navegador: entregar 1080×1440 parece correcto, pero si la pista
         * declara saber dar 3024×4032 es que ha recortado franjas para cumplir
         * la forma pedida, y ese campo ya no vuelve. `resizeMode` lo dice con
         * todas las letras donde existe: `crop-and-scale` es recortar. */
        const capsWH = track?.getCapabilities?.() as { width?: { max?: number }; height?: { max?: number } } | undefined;
        const maxW = capsWH?.width?.max ?? 0;
        const maxH = capsWH?.height?.max ?? 0;
        logEvent('camera_ready', {
          w: s?.width ?? 0, h: s?.height ?? 0,
          forma: s?.width && s?.height ? Number((s.width / s.height).toFixed(3)) : 0,
          // `formaNativa` va tumbada (lado largo ÷ corto) para poder compararla
          // con `forma` se ponga el móvil como se ponga.
          nativo: maxW && maxH ? `${maxW}x${maxH}` : 'no',
          formaNativa: Number(longAspect(maxW, maxH).toFixed(3)),
          recorta: s?.resizeMode ?? 'no',
          // Si a este navegador hubo que pedirle el fotograma del revés para
          // que llegara con la forma de la postura (Safari, ver `framing`).
          alReves: alReves.get(posturaKey(facing, postura)) === true,
          pedido: postura, objetivo: facing,
          zoom: caps ? `${caps.min}-${caps.max}` : 'no',
        });
      } catch (error) {
        if (cancelled) return;
        release();
        setZoomCaps(null);
        const name = (error as { name?: string })?.name ?? 'Error';
        logEvent(name === 'NotAllowedError' ? 'camera_permission_denied' : 'camera_failed', { name, objetivo: facing });
        setStatus('denied');
      }
    })();

    return () => { cancelled = true; release(); };
  }, [facing, generation, release, readFrameAspect]);

  /* GIRAR EL MÓVIL CON EL VISOR ABIERTO.
   *
   * Se le pide a la pista VIVA la forma de la nueva postura. `applyConstraints`
   * no corta el vídeo ni vuelve a pedir permiso: el navegador reconfigura la
   * captura y avisa por el evento `resize` del <video>, que es quien actualiza
   * la forma del visor.
   *
   * Donde el terminal no sepa dar esa forma, la llamada falla o no cambia nada
   * y se sigue con la pista que había. No se fuerza nada por CSS: lo que se ve
   * es lo que hay, y lo que hay es lo que se va a guardar. */
  useEffect(() => {
    if (status !== 'live') return;
    const track = trackRef.current;
    // La pista recién pedida ya vino con esta forma: reconfigurarla otra vez
    // solo congelaría el visor un instante para dejarlo igual.
    if (!track || appliedRef.current === orientation) return;
    let cancelled = false;
    (async () => {
      const video = videoRef.current;
      const antes = { w: video?.videoWidth ?? 0, h: video?.videoHeight ?? 0 };
      try {
        await track.applyConstraints(framing(orientation, alReves.get(posturaKey(facing, orientation)) === true));
        appliedRef.current = orientation;
      } catch { /* esta cámara no gira: se sigue con el fotograma que entrega */ }
      /* Y la misma comprobación que al arrancar, porque el giro que aplica
       * WebKit depende de la postura: la petición que llega de pie no es
       * forzosamente la que llega tumbado. */
      if (video && !cancelled) {
        await settleFrame(video, antes.w, antes.h, 600);
        await alignToPosture(video, track, facing, orientation);
      }
      // Y se repone el aumento: las líneas de arriba se lo han llevado por delante.
      if (zoomRef.current != null) await setZoom(track, zoomRef.current);
      if (!cancelled) readFrameAspect();
    })();
    return () => { cancelled = true; };
  }, [orientation, status, facing, readFrameAspect]);

  /* Con la app en segundo plano el sensor no pinta nada y sigue gastando
   * batería: se suelta al irse y se vuelve a pedir al volver. Subir
   * `generation` es lo que relanza el efecto de arriba, que en un cambio de
   * pestaña no se relanzaría solo porque `facing` no ha cambiado. */
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        if (!streamRef.current) return;
        release();
        setStatus('starting');
      } else {
        setGeneration((g) => g + 1);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [release]);

  return { videoRef, trackRef, status, setStatus, torchable, setTorchable, frameAspect, zoomCaps, applyZoom, release };
}
