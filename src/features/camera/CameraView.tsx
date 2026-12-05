'use client';

/* ------------------------------- el visor ---------------------------- *
 *  La pantalla de disparo. Se carga bajo demanda (`next/dynamic` desde la
 *  pantalla del carrete): la lógica de cámara, revelado y codificación pesa, y
 *  quien solo entra a mirar sus carretes no tiene por qué descargarla.
 *
 *  LA REGLA DE LA QUE CUELGA TODO LO DEMÁS: lo que se ve DENTRO DEL MARCO es lo
 *  que se guarda. La ventana clara del visor tiene la forma que le toca a la
 *  postura del terminal —vertical de pie, apaisada tumbado— y el disparo copia
 *  a un canvas exactamente ese rectángulo, sin girar ni estirar nada.
 *
 *  Y ALREDEDOR NO HAY NEGRO, HAY CÁMARA. El fotograma que entrega la pista casi
 *  nunca cabe justo en esa ventana: los terminales que no saben girar la pista
 *  devuelven su 4:3 tumbado se ponga el móvil como se ponga. Ese sobrante no se
 *  tira ni se disimula con una franja negra, se enseña atenuado alrededor de la
 *  ventana, a la misma escala y en continuidad exacta con ella. Se ve todo lo
 *  que ve la cámara, se sabe qué parte va a entrar en la foto, y encuadrar deja
 *  de ser adivinar qué hay justo fuera del marco.
 *
 *  Y A 1× NO SE ACERCA NADA. El fotograma cabe entero en el hueco y la ventana
 *  es un trozo suyo a su misma escala (`viewfinder` en `frame-geometry`).
 *  Antes mandaba la ventana —se llevaba el hueco entero y el fotograma se
 *  pintaba a SU escala— y con una pista apaisada y el móvil de pie eso era un
 *  aumento de 1,8× que nadie había pedido: la app veía bastante menos que la
 *  cámara del sistema con el mando puesto en 1×. Se ve más pequeña la foto en
 *  esos terminales, y a cambio se ve lo que hay.
 *
 *  Y PARA QUE NO HAYA QUE RECORTAR NADA, la pista se pide con la FORMA de la
 *  postura y no solo con sus lados (`aspectRatio`, en `use-camera`), pero
 *  PROHIBIÉNDOLE al navegador cumplirla recortando (`resizeMode: none`): donde
 *  el terminal tiene un modo nativo así, el fotograma llega ya de pie, las dos
 *  cajas del visor son la misma y la foto sale con todo lo que ve el sensor;
 *  donde no lo tiene, llega su fotograma entero y lo cuadra el visor. Lo que no
 *  puede pasar es que llegue ya acercado.
 *
 *  EL ZOOM son tres pasos —1× 1,5× 2×— y se consiguen con lo que tenga el
 *  terminal: la capacidad `zoom` de la pista si la expone y, si no, recortando
 *  (`zoom.ts` decide el reparto; aquí solo se pinta el mando y se pasa el
 *  recorte que quede al revelado). En la frontal solo hay 1×, y el paso vuelve
 *  a 1× al voltear el objetivo.
 *
 *  Y SE MIRA COMO SE MIRA LA CÁMARA DEL SISTEMA: el fotograma manda y se lleva
 *  todo el hueco que pueda; lo demás son dos franjas negras, una arriba con los
 *  ajustes y otra abajo con la tira de películas y el botón de disparo. Cuánto
 *  se ve lo calcula `viewfinder`, pero el sitio lo reparte esta pantalla: cada
 *  píxel que no gastan los mandos se lo lleva el fotograma. De ahí que la
 *  película se elija en una tira de nombres y no en una tarjeta, y que el
 *  contador y el aviso de prórroga se hayan encogido a una chapa y a un rótulo
 *  sobre la imagen.
 * --------------------------------------------------------------------- */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft, Hourglass, Image as ImageIcon, Images, Loader2, RotateCw, SwitchCamera, Zap, ZapOff,
} from 'lucide-react';
import { MONO, OVER_PHOTO, VISOR } from '@/features/ui/theme';
import { Btn, pad } from '@/features/ui/primitives';
import { FilmStrip } from './FilmStrip';
import { FxPanel, fxSummary } from './FxPanel';
import { LIVE_GRADE_ID, LiveGradeFilter, ViewfinderOverlay } from './ViewfinderOverlay';
import { resolveFilmId } from '@/features/films/films';
import { DEFAULT_RECIPE, lookFor, readRecipe, saveRecipe, type Recipe } from '@/features/films/recipe';
import { albumStatus, type AlbumStatus } from '@/features/albums/album-status';
import { readKeepOriginals, readStampPrefs, saveStampPrefs, stampOptions, type StampPrefs } from '@/features/local/prefs';
import { listPhotos, type LocalPhoto } from '@/features/local/local-library';
import { LocalImage, useLocalData } from '@/features/local/ui';
import { developFrame } from './image-processor';
import { uprightAspect, viewfinder } from './frame-geometry';
import { decodeImageFile, releaseImage } from '@/services/images/encode';
import { playShutter } from './shutter-sound';
import { useCamera, setTorch, type Facing } from './use-camera';
import { planZoom, zoomLabel, zoomStepsFor, ZOOM_DEFAULT, type ZoomPlan, type ZoomStep } from './zoom';
import { useFreeOrientation, useOrientation, type Orientation } from './use-orientation';
import DiagnosticsPanel from './DiagnosticsPanel';
import { cameraSnapshot, type CameraSnapshot } from './diagnostics';
import { logEvent } from '@/services/observability/log';
import type { Album, Identity } from '@/types/domain';

/** Qué ha pasado con el disparo, según lo cuenta la pantalla del carrete. */
export type CaptureOutcome = 'subida' | 'en-cola' | 'cerrado' | 'perdida';

/**
 * Lo que acompaña al disparo además del canvas revelado. La cámara libre lo
 * necesita para guardar la receta entera en la galería y, si se pidió, el
 * original sin revelar (un canvas del fotograma o el archivo elegido).
 */
export type CaptureExtra = { recipe: Recipe; original: HTMLCanvasElement | Blob | null };

/**
 * DOS CÁMARAS EN UNA.
 *
 *  · Con `album`: la de siempre, la de un carrete compartido —contador,
 *    cuerda, cierre en la fecha y la fecha que decida su ficha—.
 *  · Sin `album`: la CÁMARA LIBRE de la app móvil. Cada foto se revela y va a
 *    la galería del dispositivo; no hay contador ni cuerda, el fechador es una
 *    preferencia propia (panel FX) y junto al disparador está la galería.
 */
type Props = {
  album?: Album | null;
  me?: Identity | null;
  notify: (msg: string) => void;
  onBack: () => void;
  onCapture: (photo: HTMLCanvasElement, filmId: string, capturedAt: number, extra: CaptureExtra) => Promise<CaptureOutcome>;
  /** Cámara libre: abrir la galería desde la losa de la izquierda. */
  onGallery?: () => void;
};

/** La cámara libre nunca se cierra ni se gasta. */
const LIBRE: AlbumStatus = {
  counts: {}, total: 0, mine: 0, left: Number.POSITIVE_INFINITY, datePassed: false, missing: [],
  allowIncomplete: true, revealed: false, inGrace: false, canShoot: true, requireShot: false, canSeePhotos: true,
};

/** Lado largo del original que se guarda sin revelar en la cámara libre. */
const ORIGINAL_LONG_EDGE = 1920;

/** La foto más reciente de la galería, para la losa de la cámara libre. */
const latestPhoto = async (): Promise<LocalPhoto | null> => (await listPhotos())[0] ?? null;

/* Lo que se espera desde que hay luz hasta que se congela el fotograma. */
const TORCH_WARMUP = 260;
const SCREEN_WARMUP = 340;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Ancho de la columna de mandos con el móvil tumbado. */
const ASIDE = 300;

/** Lo que ve la cámara pero NO va a entrar en la foto: se enseña atenuado, no
 *  en negro. Lo justo para que se lea como fuera de cuadro sin dejar de verse:
 *  por encima de 0.7 vuelve a ser una franja negra y por debajo de 0.5 deja de
 *  distinguirse dónde está el marco. */
const OUT_OF_FRAME = 'rgba(9,7,6,0.62)';

/** La hora que se graba en la foto, fuera del cuerpo de ningún componente:
 *  leer el reloj durante un render es impuro y el analizador lo marca. */
const shotTimestamp = () => Date.now();

/** Con qué objetivo se abre el visor. Voltear siempre se puede. */
const startingFacing = (camera: string): Facing => (camera === 'frontal' ? 'user' : 'environment');

/** Botón cuadrado de icono sobre el visor (`VisorIconButton`: 40×40, radio 5). */
function IconoVisor({ onClick, disabled, aria, title, activo, children }: {
  onClick: () => void; disabled?: boolean; aria: string; title?: string; activo?: boolean; children: React.ReactNode;
}) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-label={aria} title={title}
      className="flex items-center justify-center shrink-0 active:scale-90"
      style={{
        width: 40, height: 40, borderRadius: 5, background: OVER_PHOTO,
        border: `1px solid ${VISOR.line}`, color: activo ? VISOR.yellow : VISOR.ink,
        opacity: disabled ? 0.35 : 1, transition: 'all .2s',
      }}>
      {children}
    </button>
  );
}

/** Las dos losas que flanquean el disparo (54×54, radio 8), con su rótulo debajo. */
function Losa({ onClick, disabled, aria, title, activo, rotulo, align, children }: {
  onClick: () => void; disabled?: boolean; aria: string; title?: string; activo?: boolean;
  rotulo: string; align: 'start' | 'end'; children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col" style={{ gap: 4, alignItems: align === 'start' ? 'flex-start' : 'flex-end' }}>
      <button type="button" onClick={onClick} disabled={disabled} aria-label={aria} title={title}
        className="flex items-center justify-center active:scale-90"
        style={{
          width: 54, height: 54, borderRadius: 8, background: VISOR.chrome,
          border: `1px solid ${activo ? VISOR.yellow : VISOR.line}`, color: VISOR.yellow,
          opacity: disabled ? 0.35 : 1, transition: 'all .2s',
        }}>
        {children}
      </button>
      <span className="truncate" style={{
        fontFamily: MONO, fontSize: 8, letterSpacing: '1.2px', textTransform: 'uppercase', color: VISOR.muted,
        maxWidth: 110, textAlign: align === 'start' ? 'left' : 'right',
      }}>{rotulo}</span>
    </div>
  );
}

export default function CameraView({ album, me, onBack, onCapture, notify, onGallery }: Props) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const shooting = useRef(false);
  const libre = !album;
  const locked = !!album && album.film !== 'libre';

  /* El fechador de la cámara libre (en un carrete manda su ficha). */
  const [stampPrefs, setStampPrefs] = useState<StampPrefs>(readStampPrefs);
  const stampOpts = album ? { stamp: album.dateStamp } : stampOptions(stampPrefs);
  const visorStamp = album ? album.dateStamp : stampPrefs.mode === 'nunca' ? 'ninguno' : stampPrefs.format;
  function changeStamp(prefs: StampPrefs) { setStampPrefs(prefs); saveStampPrefs(prefs); }

  /* La última foto de la galería, para la losa de la izquierda. */
  const [ultima] = useLocalData(latestPhoto, null as LocalPhoto | null);

  const [facing, setFacing] = useState<Facing>(() => startingFacing(album?.camera ?? 'trasera'));
  const selfie = facing === 'user';

  /* EL ZOOM: en qué paso está el mando. En la frontal solo hay 1×. */
  const [zoomStep, setZoomStep] = useState<ZoomStep>(ZOOM_DEFAULT);
  const pasos = zoomStepsFor(facing);

  /* CÓMO ESTÁ PUESTO EL MÓVIL, Y CÓMO ESTABA AL APRETAR EL BOTÓN.
   *
   * `orientation` va al día; `frozen` se pone al empezar un disparo y manda
   * mientras dura. Entre que se enciende el flash y que se congela el fotograma
   * pasa un tercio de segundo, y sin este congelado un giro justo ahí
   * reconfiguraría la pista a media exposición: la foto saldría con una forma
   * que quien disparó no llegó a ver. */
  const orientation = useOrientation();
  const [frozen, setFrozen] = useState<Orientation | null>(null);
  const framing = frozen ?? orientation;
  const landscape = framing === 'landscape';
  // El manifiesto declara la app en vertical; el visor pide poder girar.
  useFreeOrientation(true);

  const {
    videoRef, trackRef, status, setStatus, torchable, setTorchable, frameAspect, zoomCaps, applyZoom,
  } = useCamera(facing, framing);

  /* TEMPORAL — el diagnóstico del campo de visión (`diagnostics.ts`). Se abre
   * con una pulsación LARGA sobre el contador de fotos: el caso de prueba se da
   * en un móvil, donde no hay consola que leer, y no puede quedar a un toque de
   * distancia de quien solo quiere hacer una foto. Se quita con el panel. */
  const [diag, setDiag] = useState<CameraSnapshot | null>(null);
  const diagTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /* La foto fija se toma AQUÍ, en el manejador, que es donde se pueden mirar
   * las referencias vivas; el panel recibe números y no referencias. */
  const mirarCamara = () => setDiag(cameraSnapshot(trackRef.current, videoRef.current));
  const holdStart = () => {
    diagTimer.current = setTimeout(mirarCamara, 700);
  };
  const holdEnd = () => {
    if (diagTimer.current) clearTimeout(diagTimer.current);
    diagTimer.current = null;
  };
  useEffect(() => () => { if (diagTimer.current) clearTimeout(diagTimer.current); }, []);

  const [flashing, setFlashing] = useState(false);
  const [wound, setWound] = useState(true);
  const [flashOn, setFlashOn] = useState(true);
  const [saving, setSaving] = useState(false);

  /* LA RECETA, como en la app: película, objetivo, estilo e intensidad. Se abre
   * con la última usada; si el carrete fija película, esa manda. */
  const [recipe, setRecipe] = useState<Recipe>(() => {
    const last = readRecipe();
    return locked && album ? { ...last, filmId: resolveFilmId(album.film) } : last;
  });
  const [showFx, setShowFx] = useState(false);
  const look = lookFor(recipe);
  const filmId = look.film.id;

  function updateRecipe(patch: Partial<Recipe>) {
    setRecipe((prev) => {
      const next = { ...prev, ...patch };
      // La película fijada por el carrete no pisa la que cada cual usa en los libres.
      saveRecipe(locked ? { ...next, filmId: readRecipe().filmId } : next);
      return next;
    });
  }

  /* El estado del carrete cambia en la fecha de revelado, no cada segundo: con
   * mirarlo cada diez basta y se ahorran nueve repintados de diez. */
  const [tick, setTick] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setTick(Date.now()), 10_000);
    return () => clearInterval(id);
  }, []);

  /* El hueco donde vive el fotograma. Se mide en vez de dejárselo a CSS porque
   * hace falta el número: la ventana de la imagen se dimensiona a mano para que
   * tenga la forma exacta de la pista. Es una `ref` de función y no un objeto
   * porque el hueco cambia de sitio en el árbol al girar el móvil, y así el
   * observador se muda con él. */
  const observer = useRef<ResizeObserver | null>(null);
  const [stage, setStage] = useState({ w: 0, h: 0 });
  const stageRef = useCallback((node: HTMLDivElement | null) => {
    observer.current?.disconnect();
    observer.current = null;
    if (!node || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect;
      if (!box) return;
      setStage((prev) => (prev.w === box.width && prev.h === box.height ? prev : { w: box.width, h: box.height }));
    });
    ro.observe(node);
    observer.current = ro;
  }, []);
  useEffect(() => () => observer.current?.disconnect(), []);

  /* LA FORMA DE LA FOTO LA PONE LA POSTURA DEL MÓVIL, NO LA PISTA.
   *
   * A `getUserMedia` se le pide el fotograma girado al poner el móvil de pie,
   * pero la constraint es `ideal` y muchos terminales devuelven su 4:3 tumbado
   * igualmente: la foto salía apaisada con el móvil de pie, siempre. Así que la
   * postura manda y de la pista se toma el recorte centrado con esa forma. Si
   * la pista sí gira, `uprightAspect` devuelve la relación que ya tiene y no se
   * recorta nada. */
  const shotAspect = uprightAspect(frameAspect, !landscape);

  /* LAS DOS CAJAS DEL VISOR: manda el FOTOGRAMA, que cabe entero en el hueco, y
   * la ventana es el recorte de la foto dibujado a su misma escala.
   *
   * Escalar por la ventana —que se llevaba el hueco entero para que la foto se
   * viera grande— es un zoom aunque no se llame así: con una pista apaisada y
   * el móvil de pie, dentro del marco cabía el 56 % del ancho del fotograma
   * estirado a pantalla completa, 1,8× de aumento que nadie había pedido y la
   * razón de que la app viera menos que la cámara del sistema en 1×.
   *
   * Que el fotograma llegue apaisado con el móvil de pie es lo que hay que
   * evitar de raíz, y de eso se encarga la petición de la pista, que pide la
   * FORMA además de los lados y le prohíbe al navegador cumplirla recortando
   * (`aspectRatio` y `resizeMode` en `use-camera`). Donde hay un modo nativo
   * con esa forma, las dos cajas son la misma, la foto llena el hueco y sale
   * con todo lo que ve el sensor. */
  const { win, frame: lienzo } = viewfinder(stage.w, stage.h, frameAspect, shotAspect);

  /* CÓMO SE CONSIGUE EL PASO DE ZOOM QUE HAY PUESTO, con esta pista y este
   * terminal (`zoom.ts`): lo que sepa hacer el sensor, y el resto recortando.
   *
   * Se calcula al pintar y no se guarda en ningún estado a propósito: sale de
   * las capacidades de la pista VIVA, así que al voltear el objetivo, al girar
   * el móvil o al volver de segundo plano se recalcula solo con lo que sabe
   * hacer la pista nueva, sin que nadie tenga que acordarse de invalidarlo.
   *
   */
  const plan: ZoomPlan = planZoom(zoomStep, zoomCaps);
  /** Lo que el sensor no ha podido acercar: lo pone el recorte, en el visor y
   *  en el archivo por igual. */
  const digital = plan.digital;

  /* Y se le pide a la pista. Va en un efecto y no en el propio toque del botón
   * porque hay que reponerlo cada vez que la pista cambia: al voltear o al
   * volver de segundo plano llega una pista nueva y empieza siempre en 1×. Con `plan.hardware` en las dependencias, cualquiera
   * de esos caminos lo repone solo. */
  useEffect(() => {
    if (status !== 'live') return;
    void applyZoom(plan.hardware);
  }, [status, plan.hardware, applyZoom]);

  /* Con el visor ocupando la ventana entera, la columna de la app que queda
   * debajo no debe poder moverse: un arrastre sobre los mandos la arrastraría
   * a ella. */
  useEffect(() => {
    const previo = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previo; };
  }, []);

  const st = album && me ? albumStatus(album, me, tick) : LIBRE;
  // Con qué se va a iluminar el próximo disparo: la linterna solo entra en la
  // trasera y donde el navegador la exponga; el resto lo cubre la pantalla.
  const torchFlash = flashOn && !selfie && torchable;

  function pickFilm(id: string) {
    if (!locked) updateRecipe({ filmId: id });
  }

  // El carrete se cierra en la fecha: se sale del visor solo.
  useEffect(() => {
    if (!st.canShoot && st.datePassed) {
      notify(st.revealed ? 'El carrete se ha cerrado. Ya puedes verlo revelado.' : 'El carrete se ha cerrado.');
      onBack();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st.canShoot, st.datePassed]);

  /* Voltear no es cambiar un ajuste de la pista: hay que soltarla y pedir otra,
   * así que `useCamera` se vuelve a montar con el nuevo `facing`. */
  function flip() {
    if (status !== 'live' || saving) return;
    setStatus('starting');
    setTorchable(false);
    /* Y el zoom vuelve a 1×: el objetivo nuevo no tiene por qué llegar tan
     * lejos, y quedarse en un 2× que ahora sería recorte entero es empezar
     * perdiendo píxeles sin que nadie lo haya pedido. */
    setZoomStep(ZOOM_DEFAULT);
    setFacing((f) => (f === 'user' ? 'environment' : 'user'));
  }

  /** Cambiar de paso de zoom. Lo que haya que pedirle a la pista lo aplica el
   *  efecto de arriba, que es quien sabe reponerlo si la pista cambia. */
  function pickZoom(step: ZoomStep) {
    if (step === zoomStep || status !== 'live' || saving || shooting.current) return;
    setZoomStep(step);
  }



  async function commit(photo: HTMLCanvasElement, capturedAt: number, original: HTMLCanvasElement | Blob | null = null) {
    setSaving(true);
    let result: CaptureOutcome;
    try {
      result = await onCapture(photo, filmId, capturedAt, { recipe: { ...recipe, filmId }, original });
    } finally {
      setSaving(false);
      /* El canvas se suelta pase lo que pase: un canvas de 960×720 son casi
       * tres megas de memoria de vídeo, y en un móvil justo eso se nota al
       * tercer disparo. Los bytes que hacían falta ya están en la cola. */
      photo.width = 0; photo.height = 0;
      if (original instanceof HTMLCanvasElement) { original.width = 0; original.height = 0; }
    }

    if (result === 'cerrado') { notify('El carrete se cerró justo antes de guardar ese disparo.'); onBack(); return; }
    if (result === 'perdida') { notify('No se pudo guardar el disparo. Prueba otra vez.'); return; }
    if (result === 'en-cola') notify('Foto guardada. Se subirá cuando vuelva la conexión.');
    // La cámara libre no tiene cuerda: es la cámara del móvil, no una desechable.
    if (!libre) setWound(false);
  }

  async function shoot() {
    // El cerrojo es una referencia y no `saving`: entre que se enciende la luz
    // y que se congela el fotograma pasa un tercio de segundo, y en ese hueco
    // el botón sigue vivo. Sin esto, dos toques seguidos gastan dos fotogramas.
    if (!wound || !st.canShoot || saving || status !== 'live' || shooting.current) return;
    shooting.current = true;
    // La postura del terminal queda congelada para ESTA foto, antes de nada.
    const postura = orientation;
    setFrozen(postura);
    try {
      // Trasera: linterna del terminal. Frontal —o trasera sin linterna a mano—:
      // la pantalla en blanco. En los dos casos la luz se enciende primero, se le
      // da al sensor su momento para reexponer, y solo entonces se congela el
      // fotograma; disparar a la vez que el fogonazo sería disparar a oscuras.
      const torchFired = flashOn && !selfie && torchable && await setTorch(trackRef.current, true);
      const screenFlash = flashOn && !torchFired;

      if (screenFlash) setFlashing(true);
      await wait(torchFired ? TORCH_WARMUP : screenFlash ? SCREEN_WARMUP : 0);

      playShutter();
      const capturedAt = shotTimestamp();
      /* El fotograma entero y con su forma. `developFrame` es SÍNCRONA: mide el
       * <video> y lo copia en la misma vuelta, así que la foto no puede salir
       * medio girada aunque el móvil se mueva en ese instante. */
      const photo = developFrame(videoRef.current, capturedAt, look, { ...stampOpts, aspect: shotAspect, zoom: digital });
      /* "Conservar originales": el mismo encuadre sin revelar, sin fecha y a
       * más resolución. Solo en la cámara libre: lo de un carrete no se guarda
       * en el dispositivo. */
      const original = libre && photo && readKeepOriginals()
        ? developFrame(videoRef.current, capturedAt, lookFor(DEFAULT_RECIPE), { aspect: shotAspect, zoom: digital, noStamp: true, maxEdge: ORIGINAL_LONG_EDGE })
        : null;

      if (torchFired) void setTorch(trackRef.current, false);
      if (screenFlash) { await wait(70); setFlashing(false); }

      if (!photo) { notify('El visor aún no está listo.'); return; }
      /* Las medidas REALES del archivo que se va a guardar, en el diario
       * técnico: es lo único que permite comprobar desde un móvil, sin cable y
       * sin consola, que una foto hecha de pie se ha guardado de pie. Se mira
       * con `__revelog()`. */
      logEvent('photo_captured', {
        w: photo.width, h: photo.height,
        forma: photo.height > photo.width ? 'portrait' : 'landscape',
        postura, pista: Number(frameAspect.toFixed(3)), film: filmId, selfie,
        // Cómo se consiguió el zoom, que es lo que explica un archivo pequeño:
        // `digital` mayor que 1 es recorte, y recortar cuesta píxeles.
        zoom: zoomStep, zoomPista: plan.hardware ?? 0, zoomRecorte: Number(digital.toFixed(2)),
      });
      await commit(photo, capturedAt, original);
    } finally {
      shooting.current = false;
      setFrozen(null);
    }
  }

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !st.canShoot) return;
    let source: ImageBitmap | HTMLImageElement | null = null;
    try {
      /* `decodeImageFile` aplica la rotación EXIF al decodificar, así que una
       * foto vertical de la galería llega ya de pie y se revela de pie. */
      source = await decodeImageFile(file);
      const capturedAt = shotTimestamp();
      const photo = developFrame(source, capturedAt, look, stampOpts);
      if (photo) {
        playShutter();
        logEvent('photo_captured', {
          w: photo.width, h: photo.height,
          forma: photo.height > photo.width ? 'portrait' : 'landscape',
          postura: 'galeria', film: filmId,
        });
        // El original de una foto elegida es el propio archivo, si es JPEG (como en la app).
        const original = libre && readKeepOriginals() && file.type === 'image/jpeg' ? file : null;
        await commit(photo, capturedAt, original);
      }
    } catch {
      logEvent('photo_processing_failed', { paso: 'galeria' });
      notify('No se pudo leer esa imagen.');
    } finally {
      // El bitmap decodificado ocupa la foto entera sin comprimir: se cierra en
      // cuanto está dibujada en el canvas.
      releaseImage(source);
    }
  }

  /* ------------------------------ las piezas ------------------------- *
   *  Se arman una vez y se colocan luego en la rejilla, que es lo único que
   *  cambia entre vertical y horizontal. Así el <video> NO se desmonta al
   *  girar: la pista sigue viva, el carrete no se reinicia y el visor solo
   *  cambia de sitio. */

  /* LA FRANJA DE ARRIBA, como en la app: a la izquierda volver y el flash, en
   * el centro la película cargada en amarillo y debajo qué hace, y a la
   * derecha las que quedan y girar la cámara. */
  const barra = (
    <div className="grid items-center" style={{
      gridTemplateColumns: 'auto 1fr auto', columnGap: 10,
      padding: landscape ? '6px 10px 8px' : '6px 14px 10px',
    }}>
      <div className="flex items-center" style={{ gap: 6 }}>
        <IconoVisor onClick={onBack} aria={album ? 'Volver al carrete' : 'Volver'} title={album?.name ?? 'Volver'}>
          <ChevronLeft size={20} />
        </IconoVisor>
        <IconoVisor onClick={() => setFlashOn((f) => !f)} activo={flashOn}
          aria={flashOn ? 'Apagar flash' : 'Encender flash'}
          title={!flashOn ? 'Flash apagado'
            : torchFlash ? 'Flash del terminal'
            : selfie ? 'En la frontal el flash lo hace la pantalla'
            : 'Sin linterna aquí: fogonazo de pantalla'}>
          {flashOn ? <Zap size={18} /> : <ZapOff size={18} />}
        </IconoVisor>
      </div>

      <div className="flex flex-col items-center min-w-0 text-center" style={{ gap: 2 }}>
        <span className="truncate max-w-full" style={{
          fontFamily: MONO, fontSize: 15, fontWeight: 700, letterSpacing: '1.2px', color: VISOR.yellow,
        }}>{look.film.name}</span>
        <span className="truncate max-w-full" style={{ fontSize: 11, color: VISOR.muted }}>
          {`${look.film.category.toUpperCase()} · ${look.film.tag}`}
        </span>
      </div>

      <div className="flex items-center" style={{ gap: 6 }}>
        {/* Las que quedan del propio carrete: el contador de la desechable. */}
        {album && <div className="flex flex-col items-center justify-center"
          onPointerDown={holdStart} onPointerUp={holdEnd} onPointerCancel={holdEnd} onPointerLeave={holdEnd}
          style={{
            height: 40, minWidth: 40, padding: '0 6px', borderRadius: 5, touchAction: 'manipulation',
            border: `1px solid ${VISOR.line}`, background: OVER_PHOTO,
          }} title={`Te quedan ${Math.max(0, st.left)} de ${album.limit}`}>
          <span style={{
            fontFamily: MONO, fontWeight: 700, fontSize: 14, lineHeight: 1,
            color: st.left > 0 ? VISOR.orange : VISOR.red,
          }}>{pad(Math.max(0, st.left))}</span>
          <span style={{ fontFamily: MONO, fontSize: 7, letterSpacing: '0.14em', color: VISOR.muted, marginTop: 2 }}>EXP</span>
        </div>}
        <IconoVisor onClick={flip} disabled={status !== 'live' || saving}
          aria={selfie ? 'Usar la cámara trasera' : 'Usar la cámara frontal'}
          title={selfie ? 'Cámara frontal' : 'Cámara trasera'}>
          <SwitchCamera size={18} />
        </IconoVisor>
      </div>
    </div>
  );

  /* El estado del obturador va en una píldora sobre el fotograma, debajo del
   * mando de zoom: sobre la imagen y no en una fila propia, para no gastar una
   * fila entera de pantalla en dos palabras. */
  const estado = !st.canShoot
    ? { texto: 'CARRETE CERRADO', color: VISOR.red }
    : st.left <= 0
      ? { texto: 'CARRETE GASTADO', color: VISOR.red }
      : !wound
        ? { texto: 'DA CUERDA', color: VISOR.yellow }
        : { texto: 'LISTO', color: VISOR.ink };

  const visor = (
    <div ref={stageRef} className="relative" style={{
      background: '#000', minHeight: 140, minWidth: 0, overflow: 'hidden',
      margin: landscape ? '8px 0 8px 8px' : '0 8px', borderRadius: 14,
    }}>
      {/* LO QUE VE LA CÁMARA, ENTERO. Esta capa es el fotograma completo que
          entrega la pista, centrado y con su forma exacta, y cabe entero en el
          hueco: nada de la imagen se queda fuera de la pantalla. La ventana de
          la foto es un trozo suyo, así que dentro y fuera del marco son la
          misma imagen sin costura: nada de una copia ampliada de fondo. */}
      {/* El `scale` es el zoom que la pista no ha sabido hacer. Se aplica a
          esta capa y NO al <video>, para que crezca con ella el tinte de la
          película; y como está centrada en el hueco, ampliar por su centro
          deja dentro del marco exactamente el recorte que se va a guardar
          (`cropRect(..., zoom)`), sin una sola cuenta que cuadrar aparte. */}
      <div className="absolute" style={{
        left: '50%', top: '50%', transform: `translate(-50%, -50%) scale(${digital})`,
        width: lienzo.w || '100%', height: lienzo.h || '100%',
      }}>
        {/* En selfie el visor va en espejo, que es como uno se ve al mirarse.
            LA FOTO SALE SIN ESPEJO, a propósito: `developFrame` copia el
            fotograma crudo y el volteo es solo CSS, así que un cartel o una
            camiseta con letras se leen bien en la foto guardada. Al ser CSS
            tampoco puede colarse en la orientación del archivo, y como el
            recorte va centrado, tampoco mueve el encuadre. */}
        {/* El color de la receta, en vivo y con la misma matriz que el revelado. */}
        <video ref={videoRef} playsInline muted className="w-full h-full"
          style={{
            objectFit: 'contain', display: status === 'live' ? 'block' : 'none',
            filter: look.neutral ? 'none' : `url(#${LIVE_GRADE_ID})`,
            transform: selfie ? 'scaleX(-1)' : 'none',
          }} />
      </div>
      <LiveGradeFilter look={look} />

      {/* LA VENTANA: exactamente el rectángulo que se va a guardar. Encima, lo
          que la receta añade y un filtro de color no puede hacer (fuga de luz,
          viñeta y fecha), con la misma geometría que la foto. Hacia fuera, una
          sombra de 9999 px atenúa lo que la cámara ve y la foto no se queda. */}
      {status === 'live' && (
        <div className="absolute pointer-events-none" style={{
          left: '50%', top: '50%', transform: 'translate(-50%, -50%)',
          width: win.w || '100%', height: win.h || '100%',
          boxShadow: `0 0 0 9999px ${OUT_OF_FRAME}`,
        }}>
          <ViewfinderOverlay look={look} width={win.w || stage.w} height={win.h || stage.h}
            stampFormat={visorStamp} forceStamp={libre && stampPrefs.mode === 'siempre'} />

          {/* Lo que el visor no puede enseñar en vivo, y el estado del obturador
              cuando no está listo: pastillas arriba, como en la app. */}
          <div className="absolute flex flex-col items-center" style={{ top: 10, left: 10, right: 10, gap: 6 }}>
            {look.hasLensEffect && (
              <span style={{
                fontFamily: MONO, fontSize: 9, letterSpacing: '1.2px', textTransform: 'uppercase', color: VISOR.amber,
                background: OVER_PHOTO, border: `1px solid ${VISOR.amber}`, borderRadius: 999, padding: '4px 10px',
              }}>{`${look.lens.name} al revelar`}</span>
            )}
            {estado.texto !== 'LISTO' && (
              <span style={{
                fontFamily: MONO, fontSize: 9, letterSpacing: '1.2px', color: estado.color,
                background: OVER_PHOTO, border: `1px solid ${estado.color}`, borderRadius: 999, padding: '4px 10px',
              }}>{estado.texto}</span>
            )}
          </div>

          {/* El aviso de prórroga, pegado al fotograma como los avisos de la
              cámara del sistema: así no empuja el visor hacia abajo. */}
          {st.inGrace && (
            <div className="absolute flex items-start" style={{
              top: look.hasLensEffect || estado.texto !== 'LISTO' ? 72 : 40, left: 12, right: 12, gap: 8,
              padding: '8px 10px', borderRadius: 8,
              background: OVER_PHOTO, border: `1px solid ${VISOR.amber}`,
            }}>
              <Hourglass size={13} style={{ color: VISOR.amber, flexShrink: 0, marginTop: 2 }} />
              <p style={{ fontSize: 11.5, color: VISOR.ink, lineHeight: 1.45 }}>
                El carrete ya cerró, pero te esperan: nadie verá nada hasta que subas al menos una foto.
              </p>
            </div>
          )}
        </div>
      )}

      {/* EL MANDO DE ZOOM, en el sitio donde lo pone la cámara del sistema:
          sobre el fotograma y justo encima del borde de abajo de la ventana, no
          en una fila propia que le quitara alto a la imagen. Va aparte de la
          ventana porque aquella no recibe toques (`pointer-events: none`), y
          pegado a ELLA y no al hueco para que en un terminal cuya pista no gira
          no se quede flotando en la franja negra.

          En la frontal el mando se queda en un solo paso: ahí no hay zoom
          óptico en ningún terminal, así que acercar sería recortar y ya. */}
      {status === 'live' && (
        <div className="absolute flex justify-center" style={{
          left: 0, right: 0, bottom: win.h > 0 ? (stage.h - win.h) / 2 + 12 : 12,
        }}>
          <div className="flex items-center" style={{
            gap: 4, padding: 4, borderRadius: 999, background: OVER_PHOTO,
          }}>
            {pasos.map((step) => {
              const activo = step === zoomStep;
              return (
                <button type="button" key={step} onClick={() => pickZoom(step)}
                  className="flex items-center justify-center active:scale-90"
                  aria-label={`Zoom ${zoomLabel(step)}`} aria-pressed={activo}
                  title={`Zoom ${zoomLabel(step)}`}
                  style={{
                    width: 38, height: 38, borderRadius: 19, border: 'none',
                    background: activo ? 'rgba(242,183,5,0.2)' : 'transparent',
                    color: activo ? VISOR.yellow : VISOR.ink, transition: 'all .18s',
                    fontFamily: MONO, fontSize: 11, fontWeight: activo ? 700 : 400,
                    letterSpacing: '1.2px',
                  }}>
                  {zoomLabel(step)}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {status === 'starting' && (
        <div className="absolute inset-0 flex flex-col items-center justify-center" style={{ gap: 12 }}>
          <Loader2 size={22} className="animate-spin" style={{ color: VISOR.muted }} />
          <span style={{ fontFamily: MONO, fontSize: 11, color: VISOR.muted }}>ABRIENDO EL OBTURADOR…</span>
        </div>
      )}

      {status === 'denied' && (
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center" style={{ padding: 26, gap: 14 }}>
          <ImageIcon size={26} style={{ color: VISOR.muted }} />
          <p style={{ fontSize: 13, color: VISOR.muted, lineHeight: 1.6, maxWidth: 340 }}>
            {libre
              ? 'No hay acceso a la cámara aquí. Puedes elegir una foto de tu dispositivo: se revela con la película elegida y va a tu galería.'
              : 'No hay acceso a la cámara aquí. Puedes disparar eligiendo una foto: se revela con la misma película y tampoco la verás hasta la fecha.'}
          </p>
          {/* El botón lleva los colores del visor a mano: los del tema serían
              tinta oscura sobre negro en cuanto la app está en modo claro. */}
          <Btn variant="ghost" onClick={() => fileRef.current?.click()} disabled={!st.canShoot}
            style={{ color: VISOR.ink, border: `1px solid ${VISOR.line}` }}>Elegir foto</Btn>
        </div>
      )}

      {saving && (
        <div className="absolute inset-0 flex items-center justify-center" style={{ background: 'rgba(0,0,0,0.7)' }}>
          <span style={{ fontFamily: MONO, fontSize: 11, letterSpacing: '0.16em', color: VISOR.ink }}>
            {libre ? 'REVELANDO…' : 'GUARDANDO EN EL CARRETE…'}
          </span>
        </div>
      )}
    </div>
  );

  /* LA FRANJA DE ABAJO, como en la app: el carrusel de películas y debajo el
   * disparador, con una losa a cada lado. Donde la app pone la galería va la
   * cuerda —aquí no hay nada que mirar hasta la fecha de revelado— y a la
   * derecha el botón FX: objetivo, estilo e intensidad. */
  const shutter = landscape ? 68 : 80;
  const bloqueado = !wound || !st.canShoot || status !== 'live';

  const mandos = (
    <>
      <FilmStrip filmId={filmId} onChange={pickFilm} locked={locked} compact={landscape} />

      <div className="grid items-center" style={{
        gridTemplateColumns: '1fr auto 1fr', columnGap: 8, padding: landscape ? '10px 12px 12px' : '10px 24px 16px',
      }}>
        {libre ? (
          /* En la cámara libre, como en la app: la última foto y, al tocarla, la galería. */
          <Losa onClick={() => onGallery?.()} disabled={!onGallery || saving} align="start" rotulo="Galería"
            aria="Abrir la galería" title="Tus fotos en este dispositivo">
            {ultima
              ? <span className="block overflow-hidden" style={{ width: 44, height: 44, borderRadius: 5 }}><LocalImage photoId={ultima.id} /></span>
              : <Images size={20} />}
          </Losa>
        ) : (
          <Losa onClick={() => setWound(true)} disabled={wound} activo={!wound} align="start"
            rotulo={wound ? 'Cuerda' : 'Da cuerda'}
            aria="Dar cuerda a la película"
            title={wound ? 'La película ya está avanzada' : 'Avanza la película para el siguiente disparo'}>
            <RotateCw size={20} style={{ color: wound ? VISOR.muted : VISOR.yellow }} />
          </Losa>
        )}

        {/* Aro claro y botón rojo, como el de la desechable. */}
        <button type="button" onClick={shoot} disabled={bloqueado || saving}
          className="flex items-center justify-center shrink-0 active:scale-95"
          style={{
            width: shutter, height: shutter, borderRadius: '50%', padding: 7,
            border: `3px solid ${VISOR.ink}`, background: 'transparent',
            opacity: bloqueado ? 0.6 : 1, transition: 'opacity .2s',
          }} aria-label="Hacer fotografía">
          <span style={{
            width: '100%', height: '100%', borderRadius: '50%',
            background: bloqueado || saving ? VISOR.off : VISOR.red,
            border: `2px solid ${VISOR.redSoft}`,
            transition: 'background .2s',
          }} />
        </button>

        <Losa onClick={() => setShowFx((v) => !v)} activo={showFx} align="end"
          rotulo={fxSummary(recipe, libre ? stampPrefs : null)} aria="Ajustes: objetivo, estilo e intensidad">
          <span style={{ fontFamily: MONO, fontSize: 16, fontWeight: 700, letterSpacing: '1.2px' }}>FX</span>
        </Losa>
      </div>
    </>
  );

  return (
    /* A PANTALLA COMPLETA Y EN REJILLA.
     *
     * El resto de la app vive en una columna centrada de 520 px con sus
     * márgenes, y ahí dentro el visor era un recuadro pequeño en mitad de una
     * página. Disparar se mira a pantalla completa, así que esta vista se sale
     * de la columna con `fixed`.
     *
     * Y en rejilla porque al girar el móvil las mismas tres piezas se recolocan
     * SIN cambiar de sitio en el árbol: de pie van apiladas, tumbado el visor
     * ocupa la izquierda entera y los mandos se van a una columna a la derecha.
     * Con `flex` habría que anidarlas distinto en cada caso, React desmontaría
     * el <video> a mitad de giro y la cámara se reiniciaría en cada vuelta.
     *
     * El fondo es negro fijo y no el del tema: esto es el interior de una
     * cámara, y con la app en modo claro una pantalla blanca alrededor del
     * fotograma falsea los colores de lo que se está encuadrando.
     *
     * `zIndex` 50 y no más: los avisos (60) y el fogonazo de pantalla (80)
     * tienen que seguir viéndose por encima. */
    <div className="fixed inset-0" style={{
      display: 'grid',
      gridTemplateColumns: landscape ? `1fr ${ASIDE}px` : '1fr',
      gridTemplateRows: landscape ? 'auto 1fr' : 'auto 1fr auto',
      gridTemplateAreas: landscape ? '"visor datos" "visor mandos"' : '"datos" "visor" "mandos"',
      background: VISOR.bg, color: VISOR.ink, zIndex: 50, overflowY: 'auto',
      paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)',
      paddingLeft: 'env(safe-area-inset-left)', paddingRight: 'env(safe-area-inset-right)',
    }}>
      <div style={{ gridArea: 'datos', minWidth: 0 }}>{barra}</div>

      {/* Sin `minHeight: 0` a propósito: así el suelo de 140 px del visor cuenta
          como mínimo de la fila, y en una pantalla demasiado baja lo que pasa es
          que la rejilla se sale y la vista hace scroll, en vez de que el
          fotograma se quede sin sitio. */}
      <div style={{ gridArea: 'visor', minWidth: 0, display: 'grid', position: 'relative' }}>
        {visor}
        {/* Panel FX: sube sobre el visor, como en la app. */}
        {showFx && (
          <div className="absolute" style={{ left: 8, right: 8, bottom: 8, zIndex: 5 }}>
            <FxPanel recipe={recipe} onChange={updateRecipe} onClose={() => setShowFx(false)}
              stamp={libre ? stampPrefs : null} onStamp={libre ? changeStamp : undefined} />
          </div>
        )}
      </div>

      <div style={{
        gridArea: 'mandos', minWidth: 0, minHeight: 0, background: VISOR.bg,
        overflowY: landscape ? 'auto' : 'visible',
      }}>{mandos}</div>

      {/* El fogonazo de pantalla: blanco a pantalla completa, no solo sobre el
          visor. Es la única luz que hay en la frontal, así que tiene que salir
          del marco para iluminar de verdad la cara. */}
      {flashing && (
        <div className="fixed inset-0 pointer-events-none"
          style={{ background: '#fff', zIndex: 80 }} aria-hidden="true" />
      )}

      {/* TEMPORAL — el diagnóstico. Va por encima de todo menos del fogonazo. */}
      {diag && (
        <DiagnosticsPanel
          snap={diag} onReread={mirarCamara}
          frameAspect={frameAspect} shotAspect={shotAspect}
          win={win} lienzo={lienzo} digital={digital}
          zoomStep={zoomStep} hardwareZoom={plan.hardware}
          orientation={framing} onClose={() => setDiag(null)}
        />
      )}

      {/* capture sigue al objetivo abierto: en selfie la cámara nativa del móvil
          también debería abrirse de cara. */}
      <input ref={fileRef} type="file" accept="image/*" capture={selfie ? 'user' : 'environment'}
        onChange={onFile} className="hidden" />
    </div>
  );
}
