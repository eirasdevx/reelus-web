/**
 * Configuración y contenido de la web de presentación. Sin JSX: datos puros.
 *
 * La presentación vive en "/" y la PWA en el mismo sitio, en "/login" (acceso) y "/app".
 * NEXT_PUBLIC_WEBAPP_URL solo hace falta si algún día la PWA se mueve a otra dirección.
 */

/** Entrada a la PWA en este mismo sitio. */
export const LOGIN_PATH = "/login";

/** Solo acepta http(s); cualquier otra cosa se trata como "sin configurar". */
function safeUrl(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export const site = {
  name: "ReelUs",
  tagline: "Different lenses. Shared memories.",
  description:
    "ReelUs es una cámara de carrete para el móvil: películas analógicas, desechables y digitales de los 2000, y carretes compartidos con tus amigos que nadie ve hasta el día del revelado.",
  /** Esta web (metadata, Open Graph, sitemap). */
  url: safeUrl(process.env.NEXT_PUBLIC_SITE_URL) ?? "http://localhost:3000",
  /** La PWA: /login en este sitio, salvo que se configure otra dirección. */
  webAppUrl: safeUrl(process.env.NEXT_PUBLIC_WEBAPP_URL) ?? LOGIN_PATH,
  /** Descarga Android; null = próximamente. */
  androidUrl: safeUrl(process.env.NEXT_PUBLIC_ANDROID_URL),
  maker: "eiras.devx",
} as const;

export type FilmCategory = "Analógico" | "Cine" | "B/N" | "Instantánea" | "Desechable" | "Digital";

/** Foto de paisaje (CC0) sobre la que se enseña la película. */
export type SamplePhotoId = "lago" | "cala" | "prado" | "playa" | "costa";

export interface FilmSample {
  id: string;
  name: string;
  category: FilmCategory;
  photo: SamplePhotoId;
  description: string;
  /** Aproximación en CSS del aspecto real (la app usa su propio motor de revelado). */
  filter: string;
  /** Velo de color encima, en modo soft-light. */
  tint?: string;
  vignette?: number;
  lightLeak?: boolean;
  dateStamp?: boolean;
}

/** Las mismas películas que la app (ProfileCatalog), con la misma familia y descripción. */
export const films: FilmSample[] = [
  { id: "golden400", name: "Golden 400", category: "Analógico", photo: "playa", description: "Negativo de consumo: cálido, dorado y con grano fino.", filter: "sepia(.25) saturate(1.3) contrast(1.05)", tint: "rgba(255,170,60,.35)", vignette: 0.2 },
  { id: "portrait160", name: "Portrait 160", category: "Analógico", photo: "prado", description: "Pieles suaves, tonos pastel y contraste bajo.", filter: "sepia(.12) saturate(.85) contrast(.9) brightness(1.06)", tint: "rgba(255,200,170,.25)", vignette: 0.12 },
  { id: "vivid100", name: "Vivid 100", category: "Analógico", photo: "lago", description: "Diapositiva: color saturado y negros densos.", filter: "saturate(1.6) contrast(1.25)", vignette: 0.2 },
  { id: "vintage200", name: "Vintage 200", category: "Analógico", photo: "cala", description: "Desaturado, suave y con aspecto envejecido.", filter: "sepia(.35) saturate(.7) contrast(.85) brightness(1.05)", vignette: 0.32 },
  { id: "expired98", name: "Expired 98", category: "Analógico", photo: "prado", description: "Carrete caducado: magenta, negros lavados y fuga de luz.", filter: "sepia(.3) saturate(.75) contrast(.85) brightness(1.08)", tint: "rgba(220,90,160,.3)", vignette: 0.3, lightLeak: true },
  { id: "cross200", name: "Cross 200", category: "Analógico", photo: "lago", description: "Revelado cruzado: amarillos y verdes intensos.", filter: "saturate(1.5) contrast(1.35) hue-rotate(12deg)", tint: "rgba(200,230,60,.3)", vignette: 0.4 },
  { id: "cine500t", name: "Cine 500T", category: "Cine", photo: "costa", description: "Película de cine para tungsteno: fría y verdeazulada.", filter: "contrast(1.12) saturate(.95)", tint: "rgba(40,140,170,.35)", vignette: 0.25 },
  { id: "night800", name: "Night 800", category: "Cine", photo: "costa", description: "Urbana y nocturna: contraste fuerte, tonos fríos.", filter: "brightness(.86) contrast(1.3) saturate(.9)", tint: "rgba(40,80,200,.35)", vignette: 0.35 },
  { id: "mono400", name: "Mono 400", category: "B/N", photo: "cala", description: "Blanco y negro clásico.", filter: "grayscale(1) contrast(1.12)", vignette: 0.2 },
  { id: "mono3200", name: "Mono 3200", category: "B/N", photo: "costa", description: "Blanco y negro forzado, negros profundos.", filter: "grayscale(1) contrast(1.5) brightness(.95)", vignette: 0.3 },
  { id: "sepia", name: "Sepia", category: "B/N", photo: "lago", description: "Copia virada al sepia.", filter: "grayscale(1) sepia(.85) contrast(1.02)", vignette: 0.35 },
  { id: "instant", name: "Instant", category: "Instantánea", photo: "cala", description: "Lavada, sombras cian y luces cálidas.", filter: "saturate(.78) contrast(.8) brightness(1.08)", tint: "rgba(120,210,200,.28)", vignette: 0.38 },
  { id: "disposable", name: "Desechable", category: "Desechable", photo: "prado", description: "La de los viajes: color vivo, viñeta fuerte y fecha.", filter: "saturate(1.15) contrast(1.18)", tint: "rgba(170,210,90,.22)", vignette: 0.45, dateStamp: true },
  { id: "flash27", name: "Flash 27", category: "Desechable", photo: "playa", description: "Con flash de noche: luz dura y fondo oscuro.", filter: "brightness(1.1) contrast(1.3)", vignette: 0.6, dateStamp: true },
  { id: "ccd2005", name: "CCD 2005", category: "Digital", photo: "lago", description: "Compacta digital de los 2000: fría, viva y con fecha.", filter: "saturate(1.25) contrast(1.15) brightness(1.04)", tint: "rgba(90,150,255,.25)", vignette: 0.05, dateStamp: true },
  { id: "digi2000", name: "Digi 2000", category: "Digital", photo: "cala", description: "Primera digital: dominante magenta y poco rango.", filter: "contrast(1.25) brightness(1.06) saturate(.9)", tint: "rgba(230,80,200,.25)", vignette: 0.1, dateStamp: true },
];

export const faqs: { q: string; a: string }[] = [
  {
    q: "¿Qué diferencia hay entre la app y la web?",
    a: "La app Android es la cámara completa: películas en vivo en el visor, objetivos, álbumes locales sin conexión y carretes compartidos. La web (en esta misma dirección, en /login) es la app de carretes compartidos para el navegador: en iPhone y Android se añade a la pantalla de inicio y funciona como una app. Los carretes y la cuenta son los mismos en las dos.",
  },
  {
    q: "¿Cuándo se ven las fotos de un carrete compartido?",
    a: "En la fecha de revelado que elige quien crea el carrete. Hasta entonces nadie ve ninguna foto, tampoco las suyas: ni la imagen ni quién la hizo ni a qué hora.",
  },
  {
    q: "¿Necesito cuenta?",
    a: "Para la cámara, la galería y los álbumes locales, no: funcionan sin registro y sin conexión. Solo hace falta cuenta para compartir carretes con tu gente.",
  },
  {
    q: "¿Mis fotos se suben solas?",
    a: "No. Lo que haces con la cámara se queda en tu móvil. Solo se sube lo que tú añades a un carrete compartido, y solo lo ve la gente de ese carrete.",
  },
  {
    q: "¿Tiene publicidad o redes sociales?",
    a: "No. No hay perfiles públicos, seguidores, likes, anuncios, inteligencia artificial ni rastreadores.",
  },
];
