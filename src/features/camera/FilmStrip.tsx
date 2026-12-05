'use client';

/* ------------------------ carrusel de películas ------------------------ *
 *  Igual que en la app móvil (`CameraPage.xaml`): una fila de chapas que se
 *  desliza, la cargada en amarillo con la tinta del visor y las demás con
 *  borde fino. Lo que más se cambia, a un toque.
 * --------------------------------------------------------------------- */

import React, { useEffect, useRef } from 'react';
import { Lock } from 'lucide-react';
import { MONO, VISOR } from '@/features/ui/theme';
import { FILMS, filmById } from '@/features/films/films';
import { playDialClick } from './shutter-sound';

type Props = { filmId: string; onChange: (id: string) => void; locked?: boolean; compact?: boolean };

/** Chapa del visor (`VisorChip`). */
export function VisorChip({ on, filled, onClick, children, title, compact, role, ariaChecked, chipRef }: {
  on: boolean; filled?: boolean; onClick?: () => void; children: React.ReactNode; title?: string;
  compact?: boolean; role?: string; ariaChecked?: boolean; chipRef?: React.Ref<HTMLButtonElement>;
}) {
  return (
    <button type="button" ref={chipRef} onClick={onClick} title={title} role={role} aria-checked={ariaChecked}
      aria-pressed={role ? undefined : on}
      className="shrink-0 active:scale-95"
      style={{
        padding: filled ? (compact ? '7px 12px' : '9px 14px') : '7px 12px',
        borderRadius: 999, border: `1px solid ${on ? VISOR.yellow : VISOR.line}`,
        background: on && filled ? VISOR.yellow : 'transparent',
        color: on ? (filled ? VISOR.bg : VISOR.yellow) : filled ? VISOR.ink : VISOR.muted,
        fontFamily: MONO, fontSize: filled ? 11 : 10, letterSpacing: '1.2px', textTransform: 'uppercase',
        fontWeight: on && filled ? 700 : 400, whiteSpace: 'nowrap', transition: 'all .15s',
        scrollSnapAlign: 'center',
      }}>
      {children}
    </button>
  );
}

export function FilmStrip({ filmId, onChange, locked, compact }: Props) {
  const film = filmById(filmId);
  const scroller = useRef<HTMLDivElement | null>(null);
  const activo = useRef<HTMLButtonElement | null>(null);

  /* La chapa cargada se centra sola. Se mueve la tira A MANO en vez de con
   * `scrollIntoView`, que con el visor a pantalla completa acababa moviendo la
   * pantalla entera. */
  useEffect(() => {
    const box = scroller.current, el = activo.current;
    if (!box || !el) return;
    const destino = el.offsetLeft - (box.clientWidth - el.offsetWidth) / 2;
    box.scrollTo({ left: Math.max(0, destino), behavior: 'smooth' });
  }, [filmId]);

  if (locked) {
    return (
      <div className="flex items-center justify-center" style={{ gap: 8, padding: compact ? '8px 14px 4px' : '12px 14px 4px' }}>
        <VisorChip on filled compact={compact} title="Película fijada por quien creó el carrete">
          <span className="inline-flex items-center" style={{ gap: 6 }}>
            <Lock size={11} />{film.name}
          </span>
        </VisorChip>
      </div>
    );
  }

  return (
    <div ref={scroller} className="flex overflow-x-auto" role="radiogroup" aria-label="Película cargada"
      style={{
        gap: 8, padding: compact ? '8px 14px 4px' : '12px 14px 4px', scrollSnapType: 'x proximity',
        scrollbarWidth: 'none', msOverflowStyle: 'none', WebkitOverflowScrolling: 'touch',
      }}>
      {FILMS.map((f) => {
        const on = f.id === film.id;
        return (
          <VisorChip key={f.id} on={on} filled compact={compact} role="radio" ariaChecked={on}
            chipRef={on ? activo : undefined} title={f.tag}
            onClick={() => { if (!on) { playDialClick(); onChange(f.id); } }}>
            {f.name}
          </VisorChip>
        );
      })}
    </div>
  );
}
