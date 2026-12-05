'use client';

/* ------------------------------ selector ------------------------------ *
 *  `PhotoPickerPage` de la app: elegir varias fotos de la galería para un
 *  álbum local o para un carrete compartido. En el segundo caso se avisa de
 *  qué sale del dispositivo y no se deja pasar de los disparos que quedan.
 * --------------------------------------------------------------------- */

import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { C, MONO } from '@/features/ui/theme';
import { Btn, Header } from '@/features/ui/primitives';
import { listPhotos, type LocalPhoto } from './local-library';
import { PhotoGrid } from './PhotoGrid';
import { ConfirmSheet, useLocalData } from './ui';

export default function PhotoPicker({ title, action, max, confirmMessage, onConfirm, onBack, notify }: {
  title: string;
  action: string;
  /** Tope de selección (disparos que quedan en un carrete). */
  max?: number;
  /** Si se da, se pide confirmación antes de seguir (lo que sale del dispositivo). */
  confirmMessage?: (count: number) => string;
  onConfirm: (ids: string[]) => Promise<void>;
  onBack: () => void;
  notify: (msg: string) => void;
}) {
  const [photos, loading] = useLocalData(listPhotos, [] as LocalPhoto[]);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  function toggle(photo: LocalPhoto) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(photo.id)) next.delete(photo.id);
      else if (max !== undefined && next.size >= max) {
        notify(max === 1 ? 'Solo te queda un disparo en este carrete.' : `Solo te quedan ${max} disparos en este carrete.`);
      } else next.add(photo.id);
      return next;
    });
  }

  async function run() {
    setBusy(true);
    try {
      // En el orden de la galería, no en el de los toques.
      await onConfirm(photos.filter((p) => selected.has(p.id)).map((p) => p.id));
    } finally { setBusy(false); setConfirming(false); }
  }

  function submit() {
    if (selected.size === 0) { notify('Selecciona al menos una foto.'); return; }
    if (confirmMessage) setConfirming(true);
    else void run();
  }

  return (
    <div>
      <Header title={title} onBack={onBack} />

      {loading && <Loader2 size={20} className="animate-spin mx-auto my-8" style={{ color: C.muted }} />}
      {!loading && photos.length === 0 && (
        <p className="text-center" style={{ fontSize: 14, color: C.muted, padding: '30px 10px', lineHeight: 1.6 }}>
          No hay fotos en la galería de este dispositivo. Dispara primero con la cámara libre.
        </p>
      )}

      {photos.length > 0 && (
        <>
          <div className="flex items-center justify-between mb-3" style={{ fontFamily: MONO, fontSize: 11, color: C.muted }}>
            <span>{selected.size} {selected.size === 1 ? 'seleccionada' : 'seleccionadas'}{max !== undefined ? ` de ${max} posibles` : ''}</span>
            {selected.size > 0 && (
              <button type="button" onClick={() => setSelected(new Set())} style={{ textDecoration: 'underline' }}>Ninguna</button>
            )}
          </div>
          <PhotoGrid photos={photos} selected={selected} onTap={toggle} />
        </>
      )}

      {/* El botón se queda a la vista mientras se baja por la rejilla. */}
      <div className="sticky" style={{ bottom: 0, paddingTop: 14, paddingBottom: 'calc(10px + env(safe-area-inset-bottom, 0px))', background: C.bg }}>
        <Btn onClick={submit} disabled={busy || selected.size === 0} className="w-full">
          {busy ? 'Un momento…' : selected.size > 0 ? `${action} (${selected.size})` : action}
        </Btn>
      </div>

      {confirming && confirmMessage && (
        <ConfirmSheet title={action} action={action} message={confirmMessage(selected.size)}
          onClose={() => setConfirming(false)} onConfirm={run} />
      )}
    </div>
  );
}
