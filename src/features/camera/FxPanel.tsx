'use client';

/* ----------------------------- panel FX ------------------------------ *
 *  Objetivo, estilo e intensidad, como el panel que abre el botón FX en la
 *  app móvil. Sube sobre el visor y se cierra con el mismo botón o "Listo".
 * --------------------------------------------------------------------- */

import React, { useState } from 'react';
import { MONO, VISOR } from '@/features/ui/theme';
import { CAMERA_STAMPS, LENSES, STYLES } from '@/features/films/films';
import { STAMP_MODES, type StampPrefs } from '@/features/local/prefs';
import type { Recipe } from '@/features/films/recipe';
import { VisorChip } from './FilmStrip';

const label: React.CSSProperties = {
  fontFamily: MONO, fontSize: 10, letterSpacing: '1.2px', textTransform: 'uppercase', color: VISOR.muted,
};

/** "Fisheye · Retro · 80 %" bajo el botón FX cuando algo no es lo de por defecto. */
export function fxSummary(recipe: Recipe, stamp?: StampPrefs | null): string {
  const parts: string[] = [];
  const lens = LENSES.find((l) => l.id === recipe.lensId);
  const style = STYLES.find((s) => s.id === recipe.styleId);
  if (lens && lens.id !== LENSES[0].id) parts.push(lens.name);
  if (style && style.id !== STYLES[0].id) parts.push(style.name);
  if (recipe.intensity < 0.995) parts.push(`${Math.round(recipe.intensity * 100)} %`);
  if (stamp?.mode === 'siempre') parts.push('Fecha');
  return parts.length === 0 ? 'AJUSTES' : parts.join(' · ');
}

/* El fechador solo se ofrece en la cámara libre: dentro de un carrete la fecha
 * la decide su ficha, igual para todo el mundo. */
type Props = {
  recipe: Recipe;
  onChange: (patch: Partial<Recipe>) => void;
  onClose: () => void;
  stamp?: StampPrefs | null;
  onStamp?: (prefs: StampPrefs) => void;
};

export function FxPanel({ recipe, onChange, onClose, stamp, onStamp }: Props) {
  // Cada formato se enseña con la fecha de hoy, como en la app. Se lee una vez
  // al abrir el panel: leer el reloj en cada render es impuro.
  const [today] = useState(() => new Date());
  const fila = (titulo: string, items: { id: string; name: string; tag: string }[], value: string, key: 'lensId' | 'styleId') => (
    <div className="flex flex-col" style={{ gap: 8 }}>
      <span style={label}>{titulo}</span>
      <div className="flex overflow-x-auto" style={{ gap: 8, scrollbarWidth: 'none' }}>
        {items.map((it) => (
          <VisorChip key={it.id} on={it.id === value} title={it.tag} onClick={() => onChange({ [key]: it.id })}>
            {it.name}
          </VisorChip>
        ))}
      </div>
    </div>
  );

  return (
    <div role="dialog" aria-label="Ajustes: objetivo, estilo e intensidad" className="flex flex-col"
      style={{
        gap: 14, padding: '14px 16px 16px', borderRadius: 16,
        background: VISOR.chrome, border: `1px solid ${VISOR.line}`, color: VISOR.ink,
      }}>
      <div className="flex items-center justify-between">
        <span style={{ ...label, fontSize: 12, color: VISOR.yellow }}>Ajustes</span>
        <VisorChip on={false} onClick={onClose}><span style={{ color: VISOR.ink }}>Listo</span></VisorChip>
      </div>

      {fila('Objetivo', LENSES, recipe.lensId, 'lensId')}
      {fila('Estilo', STYLES, recipe.styleId, 'styleId')}

      {stamp && onStamp && (
        <div className="flex flex-col" style={{ gap: 8 }}>
          <span style={label}>Fecha en la foto</span>
          <div className="flex overflow-x-auto" style={{ gap: 8, scrollbarWidth: 'none' }}>
            {STAMP_MODES.map((m) => (
              <VisorChip key={m.id} on={m.id === stamp.mode} title={m.hint} onClick={() => onStamp({ ...stamp, mode: m.id })}>
                {m.name}
              </VisorChip>
            ))}
          </div>
          {stamp.mode !== 'nunca' && (
            <div className="flex overflow-x-auto" style={{ gap: 8, scrollbarWidth: 'none' }}>
              {CAMERA_STAMPS.map((f) => (
                <VisorChip key={f.id} on={f.id === stamp.format} title={f.name} onClick={() => onStamp({ ...stamp, format: f.id })}>
                  <span style={{ fontFamily: MONO }}>{f.fmt(today)}</span>
                </VisorChip>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="grid items-center" style={{ gridTemplateColumns: 'auto 1fr auto', gap: 12 }}>
        <span style={label}>Intensidad</span>
        <input type="range" min={0} max={1} step={0.01} value={recipe.intensity}
          aria-label="Intensidad de los efectos"
          onChange={(e) => onChange({ intensity: Number(e.target.value) })}
          style={{ width: '100%', accentColor: VISOR.yellow }} />
        <span style={{ fontFamily: MONO, fontSize: 11, color: VISOR.ink, width: 44, textAlign: 'right' }}>
          {Math.round(recipe.intensity * 100)} %
        </span>
      </div>
    </div>
  );
}
