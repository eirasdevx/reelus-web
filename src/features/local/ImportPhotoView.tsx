'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ImagePlus, Loader2, Save } from 'lucide-react';
import { developFrame, type Frame } from '@/features/camera/image-processor';
import type { CaptureExtra, CaptureOutcome } from '@/features/camera/CameraView';
import { FILMS, LENSES, STYLES } from '@/features/films/films';
import { lookFor, readRecipe, saveRecipe, type Recipe } from '@/features/films/recipe';
import { decodeImageFile, releaseImage } from '@/services/images/encode';
import { Btn, Header } from '@/features/ui/primitives';
import { C, MONO } from '@/features/ui/theme';
import { readKeepOriginals } from './prefs';

type Source = { image: ImageBitmap | HTMLImageElement; file: File; importedAt: number };

export default function ImportPhotoView({ onBack, onSave, notify }: {
  onBack: () => void;
  onSave: (canvas: HTMLCanvasElement, film: string, at: number, extra: CaptureExtra) => Promise<CaptureOutcome>;
  notify: (message: string) => void;
}) {
  const [source, setSource] = useState<Source | null>(null);
  const [recipe, setRecipe] = useState(readRecipe);
  // An imported photo should not acquire today's date as its capture date.
  const [dateStamp, setDateStamp] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const preview = useRef<HTMLDivElement>(null);
  const rendered = useRef<HTMLCanvasElement | null>(null);
  const alive = useRef(true);
  const locked = useRef(false);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);
  useEffect(() => () => { if (source) releaseImage(source.image); }, [source]);

  useEffect(() => {
    rendered.current = null;
    preview.current?.replaceChildren();
    if (!source) return;
    try {
      const canvas = developFrame(source.image as Frame, source.importedAt, lookFor(recipe), {
        noStamp: !dateStamp, forceStamp: dateStamp, stamp: 'clasico',
      });
      if (!canvas) throw new Error('No se pudo aplicar el filtro. Prueba con otra foto.');
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', 'Vista previa de la foto con el filtro seleccionado');
      Object.assign(canvas.style, { maxWidth: '100%', maxHeight: '48vh', width: 'auto', height: 'auto', objectFit: 'contain' });
      preview.current?.replaceChildren(canvas);
      rendered.current = canvas;
    } catch (e) {
      notify(e instanceof Error ? e.message : 'No se pudo generar la vista previa.');
    }
  }, [source, recipe, dateStamp, notify]);

  async function choose(file?: File) {
    if (!file || locked.current) return;
    locked.current = true;
    setBusy(true);
    setError('');
    let image: Source['image'] | null = null;
    try {
      if (!file.size || file.size > 60 * 1024 * 1024) throw new Error('Elige una imagen de hasta 60 MB.');
      if (file.type && !file.type.startsWith('image/')) throw new Error('El archivo debe ser una imagen.');
      image = await decodeImageFile(file);
      const w = 'naturalWidth' in image ? image.naturalWidth : image.width;
      const h = 'naturalHeight' in image ? image.naturalHeight : image.height;
      if (!w || !h || w > 20000 || h > 20000 || w * h > 210000000) throw new Error('Esta imagen es demasiado grande. Elige una copia más pequeña.');
      if (!alive.current) return;
      setSource({ image, file, importedAt: Date.now() });
      image = null;
    } catch (e) {
      if (alive.current) setError(e instanceof Error ? e.message : 'No se pudo abrir la imagen. Prueba con JPEG, PNG o WebP.');
    } finally {
      if (image) releaseImage(image);
      locked.current = false;
      if (alive.current) setBusy(false);
    }
  }

  async function save() {
    if (locked.current || !source || !rendered.current) return;
    locked.current = true;
    setBusy(true);
    setError('');
    try {
      // Save the exact preview, without reapplying effects to an already filtered image.
      const result = await onSave(rendered.current, recipe.filmId, source.importedAt, {
        recipe,
        original: readKeepOriginals() && source.file.type === 'image/jpeg' ? source.file : null,
      });
      if (!alive.current) return;
      if (result === 'perdida' || result === 'cerrado') {
        setError('No se pudo guardar la foto. Puedes volver a intentarlo.');
        return;
      }
      saveRecipe(recipe);
      notify('Foto importada con el filtro y guardada en tu galería local.');
      onBack();
    } catch {
      if (alive.current) setError('No se pudo guardar la foto en este dispositivo.');
    } finally {
      locked.current = false;
      if (alive.current) setBusy(false);
    }
  }

  const options = (label: string, key: 'filmId' | 'lensId' | 'styleId', items: { id: string; name: string }[]) => (
    <label className="flex flex-col" style={{ gap: 7, color: C.muted, fontFamily: MONO, fontSize: 12 }}>
      {label}
      <select aria-label={label} value={recipe[key]} onChange={(e) => setRecipe((r) => ({ ...r, [key]: e.target.value }))}
        style={{ width: '100%', padding: 12, borderRadius: 5, border: `1px solid ${C.line}`, background: C.card, color: C.ink }}>
        {items.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
    </label>
  );

  return (
    <div>
      <Header title="Importar foto" onBack={() => { if (!locked.current) onBack(); }} />
      <p style={{ color: C.muted, fontSize: 14, lineHeight: 1.6, marginBottom: 18 }}>
        Elige una foto de tu dispositivo y dale el acabado de ReelUs. La copia se guarda en tu galería local.
      </p>
      <input ref={input} type="file" accept="image/*" className="hidden" disabled={busy}
        aria-label="Elegir foto del dispositivo"
        onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; void choose(file); }} />
      <Btn onClick={() => input.current?.click()} disabled={busy} variant="ghost" className="flex items-center justify-center mb-5" style={{ gap: 8 }}>
        <ImagePlus size={18} /> {source ? 'Elegir otra foto' : 'Elegir foto del dispositivo'}
      </Btn>
      {busy && <p role="status" className="flex items-center" style={{ gap: 8, color: C.muted }}><Loader2 size={16} className="animate-spin" /> Preparando foto…</p>}
      {error && <p role="alert" style={{ color: C.red, margin: '12px 0' }}>{error}</p>}
      <div ref={preview} className="flex items-center justify-center" style={{ background: '#151515', borderRadius: 8, overflow: 'hidden', marginBottom: source ? 20 : 0 }} />
      {source && (
        <fieldset disabled={busy} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
          <div className="grid grid-cols-1 sm:grid-cols-3" style={{ gap: 12 }}>
            {options('Película', 'filmId', FILMS)}
            {options('Objetivo', 'lensId', LENSES)}
            {options('Estilo', 'styleId', STYLES)}
          </div>
          <label className="flex flex-col my-5" style={{ gap: 10, color: C.ink, fontSize: 13 }}>
            Intensidad · {Math.round(recipe.intensity * 100)} %
            <input type="range" min="0" max="1" step="0.01" value={recipe.intensity}
              onChange={(e) => setRecipe((r: Recipe) => ({ ...r, intensity: Number(e.target.value) }))} />
          </label>
          <label className="flex items-center mb-5" style={{ gap: 10, color: C.muted, fontSize: 13 }}>
            <input type="checkbox" checked={dateStamp} onChange={(e) => setDateStamp(e.target.checked)} /> Imprimir la fecha de hoy
          </label>
          <Btn onClick={() => void save()} className="w-full flex items-center justify-center" style={{ gap: 8 }}>
            <Save size={16} /> Guardar en mi galería
          </Btn>
          <p className="mt-3" style={{ color: C.muted, fontSize: 12, lineHeight: 1.6 }}>Después podrás añadirla a un álbum local o compartirla en un carrete.</p>
        </fieldset>
      )}
    </div>
  );
}
