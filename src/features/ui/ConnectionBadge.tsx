'use client';

/* ----------------------- el estado de la conexión --------------------- *
 *  Discreto y solo cuando hay algo que decir: sin conexión, o con fotos
 *  esperando a subir. Si todo va bien no aparece nada.
 *
 *  Existe porque el fallo silencioso era el peor: quien disparaba sin cobertura
 *  veía "no se pudo guardar, prueba otra vez" y daba la foto por perdida. Ahora
 *  la foto SÍ está guardada, y esto es lo que lo dice.
 * --------------------------------------------------------------------- */

import React from 'react';
import { CloudOff, Loader2, UploadCloud } from 'lucide-react';
import { C, MONO } from './theme';
import type { QueueState } from '@/features/photos/photo-sync';

export default function ConnectionBadge({ state, onRetry }: { state: QueueState; onRetry?: () => void }) {
  const { pending, syncing, online } = state;
  if (online && pending === 0) return null;

  const fotos = `${pending} ${pending === 1 ? 'foto' : 'fotos'}`;
  const texto = syncing ? `Subiendo ${fotos}…`
    : !online ? (pending ? `Sin conexión · ${fotos} guardadas` : 'Sin conexión')
    : `${fotos} por subir`;
  const Icono = syncing ? Loader2 : online ? UploadCloud : CloudOff;
  const color = online ? C.amber : C.muted;

  return (
    <div role="status" aria-live="polite" className="flex items-center justify-center mb-4"
      style={{
        gap: 9, background: C.panel, border: `1px solid ${C.line}`,
        /* El filo del color del estado: en ámbar hay algo esperando a subir, en
         * gris es que no hay línea. Se ve sin llegar a leer el texto. */
        borderLeft: `3px solid ${color}`, borderRadius: 6, boxShadow: C.shadow,
        padding: '10px 13px', fontFamily: MONO, fontSize: 11, letterSpacing: '0.08em', color,
      }}>
      <Icono size={13} className={syncing ? 'animate-spin' : undefined} style={{ flexShrink: 0 }} />
      <span className="truncate">{texto}</span>
      {online && pending > 0 && !syncing && onRetry && (
        <button type="button" onClick={onRetry}
          style={{ color: C.yellowInk, textDecoration: 'underline', fontFamily: MONO, fontSize: 11 }}>
          Reintentar
        </button>
      )}
    </div>
  );
}
