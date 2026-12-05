'use client';

import React from 'react';
import { Check } from 'lucide-react';
import { C, MONO } from '@/features/ui/theme';
import { Sprockets } from '@/features/ui/primitives';
import { filmById } from '@/features/films/films';
import type { LocalPhoto } from './local-library';
import { LocalImage } from './ui';

/**
 * La rejilla de fotos locales, en tira de negativo como la del carrete. Sirve
 * a la galería, a los álbumes locales y al selector (con `selected`).
 */
export function PhotoGrid({ photos, selected, onTap }: {
  photos: LocalPhoto[];
  selected?: Set<string>;
  onTap: (photo: LocalPhoto) => void;
}) {
  return (
    <div style={{ background: C.card, borderRadius: 8, padding: '9px 0', boxShadow: C.shadow }}>
      <Sprockets />
      <div className="grid grid-cols-3" style={{ gap: 6, padding: '10px 8px' }}>
        {photos.map((p) => {
          const on = selected?.has(p.id) ?? false;
          const film = filmById(p.filmId);
          return (
            <button type="button" key={p.id} onClick={() => onTap(p)}
              className="relative active:scale-98" aria-pressed={selected ? on : undefined}
              aria-label={`${film.name}, ${new Date(p.createdAt).toLocaleString('es-ES')}`}
              style={{
                aspectRatio: '4 / 3', background: '#000', borderRadius: 2, overflow: 'hidden',
                border: `${on ? 2 : 1}px solid ${on ? C.yellow : C.line}`,
              }}>
              <LocalImage photoId={p.id} style={{ opacity: selected && !on ? 0.78 : 1 }} />
              <span className="absolute truncate" style={{
                left: 0, right: 0, bottom: 0, padding: '2px 4px', fontFamily: MONO, fontSize: 8,
                letterSpacing: '0.06em', color: '#fff', background: 'rgba(8,6,5,0.55)', textAlign: 'left',
              }}>{film.name}</span>
              {selected && (
                <span className="absolute flex items-center justify-center" style={{
                  top: 4, right: 4, width: 18, height: 18, borderRadius: 9,
                  background: on ? C.yellow : 'rgba(8,6,5,0.55)', border: '1px solid rgba(255,255,255,0.7)',
                  color: C.onYellow,
                }}>{on && <Check size={12} />}</span>
              )}
            </button>
          );
        })}
      </div>
      <Sprockets />
    </div>
  );
}
