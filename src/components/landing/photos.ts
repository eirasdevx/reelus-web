import type { StaticImageData } from "next/image";
import cala from "@/assets/samples/cala-acantilados.jpg";
import costa from "@/assets/samples/costa-niebla.jpg";
import lago from "@/assets/samples/lago-alpino.jpg";
import playa from "@/assets/samples/playa-atardecer.jpg";
import prado from "@/assets/samples/prado-camino.jpg";
import type { SamplePhotoId } from "@/lib/site";

/*
 * Fotos de muestra para enseñar las películas. Todas son CC0 1.0 (dominio público, sin
 * copyright ni atribución obligatoria) de StockSnap; se dejan los créditos por cortesía.
 */

export interface SamplePhoto {
  image: StaticImageData;
  alt: string;
  author: string;
  source: string;
}

export const samplePhotos: Record<SamplePhotoId, SamplePhoto> = {
  lago: {
    image: lago,
    alt: "Lago de montaña turquesa entre pinos y picos nevados",
    author: "Aukje Leermakers",
    source: "https://stocksnap.io/photo/mountain-lake-5IGV8IZMBT",
  },
  cala: {
    image: cala,
    alt: "Cala con acantilados de roca y olas en la orilla",
    author: "Bonnie Moreland",
    source: "https://stocksnap.io/photo/coast-cliff-0WPK4I1Z5O",
  },
  prado: {
    image: prado,
    alt: "Camino de piedra entre la hierba de un prado verde con montañas al fondo",
    author: "Lili Popper",
    source: "https://stocksnap.io/photo/green-grass-T1VA15FJXL",
  },
  playa: {
    image: playa,
    alt: "Puesta de sol sobre una playa de arena",
    author: "Kristin Hardwick",
    source: "https://stocksnap.io/photo/beach-sunset-E51N1IF81B",
  },
  costa: {
    image: costa,
    alt: "Carretera de costa entre acantilados y niebla a contraluz",
    author: "Matt Bango",
    source: "https://stocksnap.io/photo/coast-cliffs-H17J2YTARL",
  },
};
