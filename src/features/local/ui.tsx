'use client';

/* ------------------------------------------------------------------ *
 *  PIEZAS DE LO LOCAL
 *
 *  · `useLocalFile` / `LocalImage`: pintan una foto de la galería desde su
 *    Blob de IndexedDB, con un object URL que se revoca al desmontar.
 *  · `Sheet`, `ChoiceSheet`, `PromptSheet`, `ConfirmSheet`: el
 *    `DialogService` de la app (elegir, escribir, confirmar) como hojas que
 *    suben desde abajo, con los colores del tema.
 *  · `useLocalData`: vuelve a leer cuando cambia la galería o un álbum.
 * ------------------------------------------------------------------ */

import React, { useEffect, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { C, DISPLAY, MONO, SCRIM } from '@/features/ui/theme';
import { Btn, inputStyle } from '@/features/ui/primitives';
import { getFile, subscribeLocal, type FileKind } from './local-library';

/** Un object URL para el archivo de una foto local, o null mientras carga. */
export function useLocalFile(photoId: string | null, kind: FileKind): string | null {
  const [state, setState] = useState<{ key: string; url: string } | null>(null);
  const key = photoId ? `${photoId}:${kind}` : '';

  useEffect(() => {
    if (!photoId) return undefined;
    let alive = true;
    let url: string | null = null;
    void getFile(photoId, kind).then((blob) => {
      if (!alive || !blob) return;
      url = URL.createObjectURL(blob);
      setState({ key: `${photoId}:${kind}`, url });
    });
    return () => { alive = false; if (url) URL.revokeObjectURL(url); };
  }, [photoId, kind]);

  return state && state.key === key ? state.url : null;
}

export function LocalImage({ photoId, kind = 'mini', fit = 'cover', style }: {
  photoId: string; kind?: FileKind; fit?: 'cover' | 'contain'; style?: React.CSSProperties;
}) {
  const url = useLocalFile(photoId, kind);
  if (!url) {
    return (
      <div className="w-full h-full flex items-center justify-center" style={style}>
        <Loader2 size={14} className="animate-spin" style={{ color: C.line }} />
      </div>
    );
  }
  return <img src={url} alt="" decoding="async" className="w-full h-full" style={{ objectFit: fit, ...style }} />;
}

/**
 * Lee algo de la galería y lo vuelve a leer cada vez que cambia.
 * `load` debe ser estable (fuera del componente o en `useCallback`).
 */
export function useLocalData<T>(load: () => Promise<T>, initial: T): [T, boolean] {
  const [data, setData] = useState<T>(initial);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let alive = true;
    const run = () => {
      void load()
        .then((value) => { if (alive) setData(value); })
        .catch(() => { /* sin IndexedDB: se queda vacío */ })
        .finally(() => { if (alive) setLoading(false); });
    };
    run();
    const stop = subscribeLocal(run);
    return () => { alive = false; stop(); };
  }, [load]);
  return [data, loading];
}

/* ------------------------------- hojas ----------------------------- */

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 flex items-end justify-center" style={{ background: 'rgba(8,6,5,0.6)', zIndex: 70 }}
      onClick={onClose}>
      <div role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}
        className="w-full kx-rise"
        style={{
          maxWidth: 520, background: C.panel, borderTop: `4px solid ${C.yellow}`,
          borderRadius: '12px 12px 0 0', padding: '18px 18px calc(22px + env(safe-area-inset-bottom, 0px))',
          boxShadow: C.shadowLift, maxHeight: '85vh', overflowY: 'auto',
        }}>
        <div className="flex items-center justify-between" style={{ gap: 12, marginBottom: 14 }}>
          <h2 style={{ fontFamily: DISPLAY, fontSize: 17, color: C.ink, letterSpacing: '0.01em' }}>{title}</h2>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="active:scale-90"
            style={{ color: C.muted, padding: 6 }}>
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export type Choice = { id: string; label: string; hint?: string; danger?: boolean; disabled?: boolean };

export function ChoiceSheet({ title, choices, onChoose, onClose }: {
  title: string; choices: Choice[]; onChoose: (id: string) => void; onClose: () => void;
}) {
  return (
    <Sheet title={title} onClose={onClose}>
      <div className="flex flex-col" style={{ gap: 8 }}>
        {choices.map((c) => (
          <button type="button" key={c.id} disabled={c.disabled} onClick={() => onChoose(c.id)}
            className="text-left active:scale-98"
            style={{
              padding: '13px 15px', borderRadius: 6, border: `1px solid ${c.danger ? C.redSoft : C.line}`,
              background: C.bg, color: c.danger ? C.red : C.ink, opacity: c.disabled ? 0.45 : 1,
            }}>
            <div style={{ fontSize: 14 }}>{c.label}</div>
            {c.hint && <div style={{ fontFamily: MONO, fontSize: 10, color: C.muted, marginTop: 4 }}>{c.hint}</div>}
          </button>
        ))}
      </div>
    </Sheet>
  );
}

export function PromptSheet({ title, label, initial = '', maxLength = 60, action = 'Guardar', onSubmit, onClose }: {
  title: string; label: string; initial?: string; maxLength?: number; action?: string;
  onSubmit: (value: string) => void | Promise<void>; onClose: () => void;
}) {
  const [value, setValue] = useState(initial);
  const [busy, setBusy] = useState(false);
  const ok = value.trim().length > 0;
  async function submit() {
    if (!ok || busy) return;
    setBusy(true);
    try { await onSubmit(value.trim()); }
    finally { setBusy(false); }
  }
  return (
    <Sheet title={title} onClose={onClose}>
      <label style={{ fontFamily: MONO, fontSize: 10, letterSpacing: '0.14em', color: C.muted, textTransform: 'uppercase' }}>
        {label}
      </label>
      <input autoFocus style={{ ...inputStyle, marginTop: 8 }} value={value} maxLength={maxLength}
        onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void submit(); }} />
      <Btn onClick={submit} disabled={!ok || busy} className="w-full mt-5">{busy ? 'Guardando…' : action}</Btn>
    </Sheet>
  );
}

export function ConfirmSheet({ title, message, action, danger, onConfirm, onClose }: {
  title: string; message: React.ReactNode; action: string; danger?: boolean;
  onConfirm: () => void | Promise<void>; onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  async function confirm() {
    if (busy) return;
    setBusy(true);
    try { await onConfirm(); }
    finally { setBusy(false); }
  }
  return (
    <Sheet title={title} onClose={onClose}>
      <p style={{ fontSize: 14, color: C.ink, lineHeight: 1.6, opacity: 0.9 }}>{message}</p>
      <div className="flex mt-6" style={{ gap: 10 }}>
        <Btn variant="ghost" onClick={onClose} disabled={busy} className="flex-1">Cancelar</Btn>
        <Btn variant={danger ? 'danger' : 'solid'} onClick={confirm} disabled={busy} className="flex-1">
          {busy ? 'Un momento…' : action}
        </Btn>
      </div>
    </Sheet>
  );
}

/** Fondo de pantalla completa para el detalle de una foto (como la mesa de luz). */
export const FULLSCREEN: React.CSSProperties = {
  position: 'fixed', inset: 0, background: SCRIM, zIndex: 55, display: 'flex', flexDirection: 'column',
};
