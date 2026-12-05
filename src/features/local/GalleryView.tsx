'use client';

/* ------------------------------ galería ------------------------------ *
 *  `GalleryPage` de la app: lo que se ha disparado con la cámara libre,
 *  guardado solo en este dispositivo. Tocar una foto abre su detalle.
 * --------------------------------------------------------------------- */

import React from 'react';
import { Camera, ImagePlus, Images, Loader2 } from 'lucide-react';
import { C, DISPLAY, MONO } from '@/features/ui/theme';
import { Btn, Header } from '@/features/ui/primitives';
import { listPhotos, type LocalPhoto } from './local-library';
import { PhotoGrid } from './PhotoGrid';
import { useLocalData } from './ui';

export default function GalleryView({ onBack, onOpen, onCamera, onImport }: {
  onBack: () => void;
  onOpen: (photo: LocalPhoto) => void;
  onCamera: () => void;
  onImport: () => void;
}) {
  const [photos, loading] = useLocalData(listPhotos, [] as LocalPhoto[]);

  return (
    <div>
      <Header title="Galería" onBack={onBack}
        right={
          <button type="button" onClick={onCamera} className="flex items-center active:scale-95"
            aria-label="Abrir la cámara"
            style={{ gap: 7, color: C.yellowInk, border: `1px solid ${C.line}`, borderRadius: 4, padding: '7px 11px' }}>
            <Camera size={14} />
            <span style={{ fontFamily: MONO, fontSize: 11, letterSpacing: '0.12em' }}>CÁMARA</span>
          </button>
        } />

      <p className="mb-5" style={{ fontSize: 13, color: C.muted, lineHeight: 1.6 }}>
        Tus fotos, ya reveladas y guardadas solo en este dispositivo. No se suben a ningún sitio
        salvo que tú las elijas para un carrete compartido.
      </p>

      <Btn onClick={onImport} className="w-full flex items-center justify-center mb-5" style={{ gap: 8 }}>
        <ImagePlus size={18} /> Importar foto y aplicar filtro
      </Btn>

      {loading && <Loader2 size={20} className="animate-spin mx-auto my-8" style={{ color: C.muted }} />}

      {!loading && photos.length === 0 && (
        <div className="text-center" style={{ border: `1px dashed ${C.line}`, borderRadius: 8, padding: '36px 24px', background: C.panel }}>
          <Images size={30} style={{ color: C.yellowInk, margin: '0 auto 16px' }} />
          <div style={{ fontFamily: DISPLAY, fontSize: 17, color: C.ink }}>LA GALERÍA ESTÁ VACÍA</div>
          <p className="mt-3" style={{ color: C.muted, fontSize: 14, lineHeight: 1.6 }}>
            Importa una foto del dispositivo o dispara con la cámara libre y elige su película.
          </p>
          <Btn onClick={onCamera} className="mt-6 inline-flex items-center justify-center" style={{ gap: 8 }}>
            <Camera size={16} /> Abrir la cámara
          </Btn>
        </div>
      )}

      {photos.length > 0 && (
        <>
          <div className="flex items-center mb-3" style={{ gap: 12 }}>
            <span style={{ fontFamily: DISPLAY, fontSize: 15, letterSpacing: '0.04em', color: C.ink }}>TUS FOTOS</span>
            <div className="flex-1 kx-band" aria-hidden style={{ height: 2, opacity: 0.5 }} />
            <span style={{ fontFamily: MONO, fontSize: 10, letterSpacing: '0.1em', color: C.muted }}>
              {photos.length} {photos.length === 1 ? 'FOTO' : 'FOTOS'}
            </span>
          </div>
          <PhotoGrid photos={photos} onTap={onOpen} />
        </>
      )}
    </div>
  );
}
