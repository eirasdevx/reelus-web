import Image from "next/image";
import type { FilmSample } from "@/lib/site";
import { samplePhotos } from "./photos";

/**
 * Una foto de paisaje real (CC0) revelada con la aproximación de cada película: filtro de
 * color, velo, viñeta, fuga de luz y fecha impresa, todo en CSS encima de la misma imagen.
 */
export function FilmFrame({ film, className = "", priority = false }: { film: FilmSample; className?: string; priority?: boolean }) {
  const photo = samplePhotos[film.photo];
  const vignette = film.vignette ?? 0;
  return (
    <div className={`relative aspect-[4/3] overflow-hidden rounded-[3px] bg-black ${className}`}>
      <div className="absolute inset-0" style={{ filter: film.filter }}>
        <Image
          src={photo.image}
          alt={`${photo.alt}, con la película ${film.name}`}
          fill
          sizes="(min-width: 1024px) 270px, (min-width: 640px) 33vw, 50vw"
          placeholder="blur"
          priority={priority}
          className="object-cover"
        />
      </div>

      {film.tint && <div className="absolute inset-0 mix-blend-soft-light" style={{ background: film.tint }} />}
      {film.lightLeak && (
        <div
          className="absolute inset-0 mix-blend-screen"
          style={{ background: "radial-gradient(circle at 100% 12%, rgba(255,104,36,.75), rgba(255,104,36,.2) 35%, transparent 65%)" }}
        />
      )}
      {vignette > 0 && (
        <div
          className="absolute inset-0"
          style={{ background: `radial-gradient(circle, transparent 50%, rgba(0,0,0,${Math.min(0.85, vignette * 1.1)}) 100%)` }}
        />
      )}
      {film.dateStamp && (
        <span className="absolute bottom-[6%] right-[6%] font-mono text-[11px] font-semibold tracking-wider text-[#ff8a24] [text-shadow:0_0_6px_rgba(255,138,36,.7),0_1px_3px_rgba(0,0,0,.75)]">
          &apos;26 12 03
        </span>
      )}
    </div>
  );
}
