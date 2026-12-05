import type { MetadataRoute } from "next";

/**
 * Manifest de la PWA (Next lo sirve en /manifest.webmanifest y lo enlaza solo).
 * Se instala desde /login o /app y abre directamente /app.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    // `id` ancla la identidad de la app instalada aunque cambie `start_url`.
    id: "/app",
    name: "ReelUs — carretes compartidos",
    short_name: "ReelUs",
    description: "La cámara de carrete que se revela con tus amigos.",
    start_url: "/app",
    // Todo el sitio: los enlaces a /login (correos) y a / se quedan dentro de la app instalada.
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    // Fondo del splash: el mismo del icono, sin destello blanco al abrir.
    background_color: "#222222",
    theme_color: "#131010",
    lang: "es",
    dir: "ltr",
    categories: ["photo", "social", "lifestyle"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      // Android recorta a la forma del lanzador: el dibujo va dentro del círculo seguro.
      { src: "/icons/maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
