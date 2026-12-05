/* ------------------- el diagnóstico del campo de visión --------------- *
 *  TEMPORAL. Esto no es una función de la app: es el instrumental para una
 *  sola pregunta, la del vídeo de prueba —"CARRETAZO a 1× ve menos que la
 *  cámara del sistema a 1×"—, y se quita cuando esa pregunta esté cerrada.
 *
 *  La pregunta no se puede contestar leyendo el código, porque el recorte
 *  puede venir de tres sitios distintos y los tres acaban en un fotograma con
 *  la forma "correcta":
 *
 *  1. OTRO CRISTAL. `facingMode: environment` no dice CUÁL de las traseras.
 *     Donde hay gran angular, principal y teleobjetivo, el navegador elige, y
 *     su elección no tiene por qué ser la que el terminal llama 1×.
 *
 *  2. EL NAVEGADOR RECORTA PARA CUMPLIR LO QUE SE LE PIDE. A la pista se le
 *     piden lados Y FORMA (`aspectRatio`), y Chrome sabe cumplir una forma
 *     RECORTANDO el fotograma nativo por el centro (`resizeMode:
 *     crop-and-scale`). El resultado llega con la forma pedida y con menos
 *     campo, y `getSettings()` no lo delata: hay que comparar la forma que
 *     llega con la forma MÁXIMA que la pista dice saber dar.
 *     CERRADA: la petición lleva `resizeMode: { ideal: 'none' }`, que es
 *     pedirle un modo nativo y no un recorte. Se sigue midiendo porque es
 *     `ideal` y hay navegadores que la ignoran.
 *
 *  3. EL VISOR RECORTABA PARA LLENAR EL HUECO. La ventana clara se llevaba la
 *     pantalla entera y el fotograma se pintaba a su escala: con una pista
 *     apaisada y el móvil de pie, dentro del marco cabía el 56 % del ancho del
 *     sensor. No era `object-fit: cover`, pero el efecto sobre la imagen era
 *     exactamente el mismo.
 *     CERRADA: ahora manda el fotograma, cabe entero en el hueco y la ventana
 *     es un recorte suyo a su escala (`viewfinder`). El visor ya no amplía.
 *
 *  Los tres se multiplican, y lo único que se puede comparar con el vídeo es
 *  el producto: QUÉ FRACCIÓN DEL SENSOR ENTRA EN EL MARCO. Eso es lo que
 *  calcula este módulo, y por eso las cuentas van separadas del navegador: se
 *  pueden probar sin cámara.
 * --------------------------------------------------------------------- */

/** Una forma tumbada: lado largo ÷ lado corto, siempre ≥ 1. La postura no
 *  interesa para comparar campos de visión, solo la proporción. */
export function longAspect(w: number, h: number): number {
  if (!(w > 0) || !(h > 0)) return 0;
  return w >= h ? w / h : h / w;
}

/** Qué parte de cada eje del fotograma se está viendo. 1 = entero. */
export type Coverage = { long: number; short: number };

const FULL: Coverage = { long: 1, short: 1 };

/**
 * CUÁNTO CAMPO SE HA DEJADO EL NAVEGADOR POR EL CAMINO.
 *
 * Se compara la forma que ENTREGA la pista con la forma MÁXIMA que la misma
 * pista declara saber dar (`getCapabilities().width.max/height.max`), que es
 * el fotograma completo del sensor. Si no coinciden, alguien ha recortado: un
 * navegador nunca añade campo, solo quita.
 *
 * Devuelve la fracción de cada eje que sobrevive, en ejes DEL SENSOR —largo y
 * corto—, no de la pantalla.
 */
export function sensorCoverage(nativeAspect: number, deliveredAspect: number): Coverage {
  if (!(nativeAspect > 0) || !(deliveredAspect > 0)) return FULL;
  // Más alargado que el sensor: le han quitado franjas al lado corto.
  if (deliveredAspect > nativeAspect) return { long: 1, short: nativeAspect / deliveredAspect };
  // Menos alargado: le han quitado franjas al lado largo.
  if (deliveredAspect < nativeAspect) return { long: deliveredAspect / nativeAspect, short: 1 };
  return FULL;
}

/** Lo que entra en el marco, por ejes de pantalla, y de dónde sale cada
 *  recorte. Todo en fracción del sensor: 1 = el campo completo. */
export type Framed = {
  x: number; y: number;
  browser: { x: number; y: number };
  viewfinder: { x: number; y: number };
};

/**
 * LO QUE ENTRA EN EL MARCO, EN FRACCIÓN DEL SENSOR, mirado por los ejes de la
 * PANTALLA: ancho y alto tal y como los ve quien encuadra.
 *
 * Junta los dos recortes —el del navegador y el del visor— porque se
 * multiplican: si el navegador entrega el 75 % del ancho del sensor y el visor
 * enseña el 56 % de eso, dentro del marco hay el 42 % del ancho del sensor, y
 * el aumento aparente frente a la cámara del sistema es 1 ÷ 0,42 = 2,4×.
 */
export function framedFraction(args: {
  /** Forma tumbada del fotograma máximo de la pista. */
  nativeAspect: number;
  /** Lo que mide el fotograma que está llegando. */
  deliveredW: number; deliveredH: number;
  /** La ventana clara del visor, en píxeles de pantalla. */
  winW: number; winH: number;
  /** El fotograma entero a esa misma escala. */
  frameW: number; frameH: number;
  /** El zoom que pone el recorte. 1 = ninguno. */
  digital: number;
}): Framed {
  const { nativeAspect, deliveredW, deliveredH, winW, winH, frameW, frameH } = args;
  const z = args.digital > 1 ? args.digital : 1;

  /* El recorte del navegador, pasado de ejes del sensor a ejes de pantalla:
   * con un fotograma de pie, el lado largo del sensor es el ALTO. */
  const cob = sensorCoverage(nativeAspect, longAspect(deliveredW, deliveredH));
  const dePie = deliveredH >= deliveredW;
  const browser = dePie ? { x: cob.short, y: cob.long } : { x: cob.long, y: cob.short };

  /* El recorte del visor: qué parte del fotograma entregado cae dentro de la
   * ventana clara. El zoom digital encoge las dos por igual. */
  const viewfinder = {
    x: frameW > 0 ? Math.min(1, winW / frameW / z) : 1,
    y: frameH > 0 ? Math.min(1, winH / frameH / z) : 1,
  };

  return { x: browser.x * viewfinder.x, y: browser.y * viewfinder.y, browser, viewfinder };
}

/* ------------------------- lo que dice el navegador ------------------ */

export type TrackFacts = {
  label: string;
  settings: Record<string, unknown>;
  capabilities: Record<string, unknown>;
  constraints: Record<string, unknown>;
  /** La forma tumbada del fotograma MÁXIMO que declara la pista: el sensor
   *  entero. 0 si no lo expone —Safari no expone `getCapabilities`—, y
   *  entonces el recorte del navegador no se puede medir desde aquí. */
  nativeAspect: number;
  /** Lo que la pista dice de sí misma sobre el recorte: `crop-and-scale`
   *  significa que el navegador SE RESERVA recortar para cumplir lo pedido. */
  resizeMode: string;
};

const asRecord = (v: unknown): Record<string, unknown> =>
  (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});

export function trackFacts(track: MediaStreamTrack | null): TrackFacts | null {
  if (!track) return null;
  let settings: Record<string, unknown> = {};
  let capabilities: Record<string, unknown> = {};
  let constraints: Record<string, unknown> = {};
  try { settings = asRecord(track.getSettings?.()); } catch { /* sin datos */ }
  try { capabilities = asRecord(track.getCapabilities?.()); } catch { /* Safari */ }
  try { constraints = asRecord(track.getConstraints?.()); } catch { /* sin datos */ }

  const maxW = Number(asRecord(capabilities.width).max ?? 0);
  const maxH = Number(asRecord(capabilities.height).max ?? 0);

  return {
    label: track.label || '(sin nombre)',
    settings, capabilities, constraints,
    nativeAspect: longAspect(maxW, maxH),
    resizeMode: String(settings.resizeMode ?? '—'),
  };
}

/**
 * LA FOTO FIJA DE LA PISTA Y DEL <video> EN UN INSTANTE.
 *
 * Se arma fuera de React a propósito: quien la pide lo hace desde un manejador
 * —la pulsación larga, el botón de releer—, que es donde se pueden mirar las
 * referencias vivas. El panel recibe números y no referencias, y así lo que se
 * lee y lo que se copia son el mismo informe.
 */
export type CameraSnapshot = {
  facts: TrackFacts | null;
  /** El fotograma que está llegando, en píxeles de la pista. */
  vw: number; vh: number;
  /** El hueco que ocupa el <video> en pantalla, en píxeles CSS. */
  cw: number; ch: number;
};

export function cameraSnapshot(track: MediaStreamTrack | null, video: HTMLVideoElement | null): CameraSnapshot {
  return {
    facts: trackFacts(track),
    vw: video?.videoWidth ?? 0,
    vh: video?.videoHeight ?? 0,
    cw: video?.clientWidth ?? 0,
    ch: video?.clientHeight ?? 0,
  };
}

/* -------------------------- el censo de objetivos -------------------- */

export type LensProbe = {
  /** Recortado: el identificador entero es largo y no aporta nada a la vista. */
  deviceId: string;
  label: string;
  /** El fotograma más grande que sabe dar, que es su campo completo. */
  maxW: number; maxH: number;
  /** Lo que declara saber acercar, si lo declara. */
  zoom: { min: number; max: number } | null;
  /** Por qué no se ha podido mirar, si no se ha podido. */
  error?: string;
};

/**
 * ABRE UNA A UNA TODAS LAS CÁMARAS Y LES PREGUNTA CUÁNTO VEN.
 *
 * Es la única manera de saber si `facingMode: environment` está cogiendo la
 * principal o alguna de las otras traseras: el nombre de la pista no siempre
 * lo dice, y cuando lo dice no lo dice igual en dos terminales. Lo que sí se
 * puede comparar es el fotograma máximo de cada una —el gran angular, la
 * principal y el teleobjetivo casi nunca comparten sensor— y el rango de zoom
 * que declara cada una.
 *
 * Cada pista se suelta en el acto. Aun así puede fallar en terminales que no
 * dejan abrir dos cámaras a la vez con el visor vivo: el fallo se anota por
 * objetivo en vez de tumbar el censo entero.
 */
export async function probeLenses(): Promise<LensProbe[]> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) return [];
  const devices = await navigator.mediaDevices.enumerateDevices();
  const camaras = devices.filter((d) => d.kind === 'videoinput');

  const out: LensProbe[] = [];
  for (const d of camaras) {
    const base: LensProbe = {
      deviceId: d.deviceId.slice(0, 8),
      label: d.label || '(sin nombre)',
      maxW: 0, maxH: 0, zoom: null,
    };
    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        /* Un número imposible a propósito: el navegador entrega el mayor que
         * tenga, y ese es el fotograma completo del sensor. Sin `aspectRatio`,
         * que es justo la constraint que podría estar recortándolo. */
        video: { deviceId: { exact: d.deviceId }, width: { ideal: 8192 }, height: { ideal: 8192 } },
        audio: false,
      });
      const [t] = stream.getVideoTracks();
      const s = asRecord(t?.getSettings?.());
      let caps: Record<string, unknown> = {};
      try { caps = asRecord(t?.getCapabilities?.()); } catch { /* Safari */ }
      const z = asRecord(caps.zoom);
      out.push({
        ...base,
        label: t?.label || base.label,
        maxW: Number(asRecord(caps.width).max ?? s.width ?? 0),
        maxH: Number(asRecord(caps.height).max ?? s.height ?? 0),
        zoom: Number(z.max ?? 0) > 0 ? { min: Number(z.min ?? 0), max: Number(z.max ?? 0) } : null,
      });
    } catch (e) {
      out.push({ ...base, error: (e as { name?: string })?.name ?? 'Error' });
    } finally {
      stream?.getTracks().forEach((t) => t.stop());
    }
  }
  return out;
}
