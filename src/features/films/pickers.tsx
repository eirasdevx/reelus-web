'use client';

/* --------- dónde se elige película y formato de fecha ---------------- *
 *  Dos formas de elegir lo mismo más el escaparate: la cuadrícula de la ficha
 *  del carrete y el muestrario que se enseña sin haber entrado todavía en
 *  ninguno. La de dentro del visor vive en `features/camera/FilmStrip`, que va
 *  con los colores fijos de la cámara y no con los del tema.
 * --------------------------------------------------------------------- */

import React, { useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Loader2, X } from 'lucide-react';
import { C, DISPLAY, MONO, SCRIM } from '@/features/ui/theme';
import { Sprockets, pad } from '@/features/ui/primitives';
import { DATE_STAMPS, FILMS, FREE_GRADIENT, resolveFilmId, type Film } from './films';
import { useFilmSamples } from './film-samples';

/* ------------- selector en la ficha: cuadrícula, no carrusel -------- */
export function FilmGrid({ value, onChange, includeFree }: { value: string; onChange: (id: string) => void; includeFree?: boolean }) {
  const samples = useFilmSamples();
  const options: (Film | { id: string; name: string; gradient: string })[] = includeFree
    ? [{ id: 'libre', name: 'Libre', gradient: FREE_GRADIENT }, ...FILMS]
    : FILMS;
  return (
    <div className="grid grid-cols-2" style={{ gap: 8 }}>
      {options.map((f) => {
        const on = resolveFilmId(value) === f.id;
        const muestra = samples?.[f.id];
        return (
          <button type="button" key={f.id} onClick={() => onChange(f.id)} className="text-left active:scale-95"
            aria-pressed={on}
            style={{
              borderRadius: 5, overflow: 'hidden',
              border: `1px solid ${on ? C.yellow : C.line}`,
              background: on ? C.tintYellow : C.bg, transition: 'all .15s',
            }}>
            <div className="relative" style={{ aspectRatio: '4 / 3', background: f.gradient }}>
              {f.id === 'libre' ? (
                /* 'Libre' no tiene un look propio: se enseñan todas en tira. */
                <div className="absolute inset-0 flex">
                  {FILMS.map((s) => (
                    <div key={s.id} className="flex-1" style={{ background: s.gradient, overflow: 'hidden' }}>
                      {samples?.[s.id] && (
                        <img src={samples[s.id] as string} alt="" decoding="async" className="w-full h-full" style={{ objectFit: 'cover' }} />
                      )}
                    </div>
                  ))}
                </div>
              ) : muestra ? (
                <img src={muestra} alt={`Ejemplo revelado con ${f.name}`} decoding="async" className="w-full h-full" style={{ objectFit: 'cover' }} />
              ) : (
                <div className="absolute inset-0 flex items-center justify-center">
                  <Loader2 size={13} className="animate-spin" style={{ color: 'rgba(255,255,255,0.7)' }} />
                </div>
              )}
            </div>
            <div className="truncate" style={{
              padding: '8px 9px', fontFamily: MONO, fontSize: 11, color: on ? C.yellowInk : C.ink,
            }}>{f.name}</div>
          </button>
        );
      })}
    </div>
  );
}

/* ------ formato de fecha: se elige viendo cómo queda impreso -------- */
export function DateStampGrid({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  // La muestra usa la hora actual, que es lo que se grabaría al disparar ahora.
  const [ahora] = useState(() => Date.now());
  return (
    <div className="grid grid-cols-2" style={{ gap: 8 }}>
      {DATE_STAMPS.map((s) => {
        const on = value === s.id;
        const ejemplo = s.fmt(new Date(ahora));
        return (
          <button type="button" key={s.id} onClick={() => onChange(s.id)} className="text-left active:scale-95"
            aria-pressed={on}
            style={{
              padding: '10px 12px', borderRadius: 5,
              border: `1px solid ${on ? C.yellow : C.line}`,
              background: on ? C.tintYellow : C.bg, transition: 'all .15s',
            }}>
            <div className="truncate" style={{
              fontFamily: MONO, fontSize: 13, fontWeight: 700,
              color: ejemplo ? (on ? C.orange : C.ink) : C.muted,
            }}>
              {ejemplo || '—'}
            </div>
            <div className="truncate" style={{ fontFamily: MONO, fontSize: 9, letterSpacing: '0.12em', color: C.muted, marginTop: 4 }}>
              {s.name.toUpperCase()}
            </div>
          </button>
        );
      })}
    </div>
  );
}

/* ---------------- muestrario: carrusel horizontal ------------------- */
const CARD_W = 196;

export function Muestrario() {
  const samples = useFilmSamples();
  const [zoom, setZoom] = useState<{ film: Film; url: string } | null>(null);
  const [page, setPage] = useState(0);
  const scroller = useRef<HTMLDivElement | null>(null);

  function onScroll() {
    const el = scroller.current;
    if (!el) return;
    setPage(Math.round(el.scrollLeft / (CARD_W + 10)));
  }

  function nudge(dir: number) {
    scroller.current?.scrollBy({ left: dir * (CARD_W + 10), behavior: 'smooth' });
  }

  const items = FILMS.map((f) => ({ film: f, url: samples?.[f.id] || null }));
  const atStart = page <= 0;
  const atEnd = page >= FILMS.length - 1;

  return (
    <div className="mt-10">
      <div className="flex items-end justify-between mb-3" style={{ gap: 12 }}>
        <div>
          <div style={{ fontFamily: MONO, fontSize: 10, letterSpacing: '0.22em', color: C.muted }}>EL MUESTRARIO</div>
          <p className="mt-2" style={{ fontSize: 13, color: C.muted, lineHeight: 1.5 }}>
            Cada película, revelada sobre una foto de ejemplo.
          </p>
        </div>
        <div className="flex shrink-0" style={{ gap: 6 }}>
          {([[-1, ChevronLeft, atStart, 'Anterior'], [1, ChevronRight, atEnd, 'Siguiente']] as const).map(([dir, Icon, off, label]) => (
            <button type="button" key={label} onClick={() => nudge(dir)} aria-label={label} className="active:scale-90"
              style={{
                width: 32, height: 32, borderRadius: 4, border: `1px solid ${C.line}`,
                color: off ? C.line : C.ink, display: 'flex', alignItems: 'center', justifyContent: 'center',
                transition: 'color .2s',
              }}>
              <Icon size={16} />
            </button>
          ))}
        </div>
      </div>

      <div style={{ background: C.card, borderRadius: 6, padding: '8px 0' }}>
        <Sprockets />
        <div ref={scroller} onScroll={onScroll} className="flex overflow-x-auto"
          style={{
            gap: 10, padding: '12px 10px', scrollSnapType: 'x mandatory',
            scrollbarWidth: 'none', msOverflowStyle: 'none', WebkitOverflowScrolling: 'touch',
          }}>
          {items.map(({ film, url }, i) => (
            <button type="button" key={film.id} onClick={() => url && setZoom({ film, url })} className="text-left shrink-0 active:scale-98"
              style={{
                width: CARD_W, border: `1px solid ${C.line}`, borderRadius: 3,
                overflow: 'hidden', background: C.bg, scrollSnapAlign: 'start',
                // Columna flex a propósito: el carrusel estira todas las tarjetas
                // a la altura de la más alta y Chromium CENTRA verticalmente el
                // contenido de un <button>, así que a la tarjeta cuyo pie ocupa
                // una línea menos se le bajaba la muestra unos píxeles y las
                // cinco fotos dejaban de estar a la misma altura.
                display: 'flex', flexDirection: 'column', alignItems: 'stretch',
              }}>
              <div className="relative" style={{ aspectRatio: '4 / 3', background: '#000', flexShrink: 0 }}>
                {url ? (
                  <img src={url} alt={`Ejemplo con película ${film.name}`} loading="lazy" decoding="async"
                    className="w-full h-full" style={{ objectFit: 'cover' }} />
                ) : (
                  <div className="absolute inset-0 flex items-center justify-center">
                    <Loader2 size={14} className="animate-spin" style={{ color: C.line }} />
                  </div>
                )}
                <span className="absolute" style={{ top: 3, left: 5, fontFamily: MONO, fontSize: 8, color: C.amber }}>
                  {pad(i + 1)}
                </span>
              </div>
              <div style={{ padding: '9px 10px 10px' }}>
                <div style={{ fontFamily: MONO, fontSize: 11, color: C.ink }}>{film.name}</div>
                {/* Dos líneas reservadas siempre: los pies van de 33 a 43
                    caracteres y sin esto unas tarjetas salían más bajas que
                    otras. Con el hueco fijo todas son idénticas. */}
                <div style={{ fontSize: 10, color: C.muted, marginTop: 3, lineHeight: 1.4, minHeight: '2.8em' }}>{film.tag}</div>
              </div>
            </button>
          ))}
        </div>
        <Sprockets />
      </div>

      <div className="flex justify-center mt-3" style={{ gap: 6 }}>
        {FILMS.map((f, k) => (
          <span key={f.id} style={{
            width: k === page ? 18 : 6, height: 6, borderRadius: 3,
            background: k === page ? C.yellow : C.line, transition: 'all .25s',
          }} />
        ))}
      </div>

      {zoom && (
        <div className="fixed inset-0 flex flex-col items-center justify-center"
          role="dialog" aria-modal="true" aria-label={`Muestra de la película ${zoom.film.name}`}
          style={{ background: SCRIM, zIndex: 70, padding: 18 }} onClick={() => setZoom(null)}>
          <img src={zoom.url} alt="" style={{ maxWidth: '100%', maxHeight: '64vh', borderRadius: 3 }}
            onClick={(e) => e.stopPropagation()} />
          <div className="text-center mt-5" style={{ maxWidth: 320 }}>
            <div style={{ fontFamily: DISPLAY, fontSize: 18 }}>{zoom.film.name}</div>
            <p className="mt-2" style={{ fontSize: 13, color: C.muted, lineHeight: 1.55 }}>{zoom.film.tag}</p>
          </div>
          <button type="button" className="mt-6" aria-label="Cerrar" style={{ color: C.muted }} onClick={() => setZoom(null)}><X size={22} /></button>
        </div>
      )}
    </div>
  );
}
