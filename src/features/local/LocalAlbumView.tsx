'use client';

/* --------------------------- carrete local ---------------------------- *
 *  `AlbumDetailPage` de la app: un álbum privado de este dispositivo.
 *  Añadir fotos de la galería, renombrar, elegir portada, quitar fotos y
 *  eliminar el álbum (las fotos se quedan en la galería).
 * --------------------------------------------------------------------- */

import React, { useCallback, useState } from 'react';
import { ImagePlus, Loader2, Pencil, Trash2 } from 'lucide-react';
import { C, DISPLAY, MONO } from '@/features/ui/theme';
import { Btn, Card, Header } from '@/features/ui/primitives';
import {
  albumPhotos, deleteAlbum, getAlbum, removePhotoFromAlbum, renameAlbum, setAlbumCover,
  type LocalAlbum, type LocalPhoto,
} from './local-library';
import { PhotoGrid } from './PhotoGrid';
import { ChoiceSheet, ConfirmSheet, PromptSheet, useLocalData } from './ui';

type Sheet = { kind: 'photo'; photo: LocalPhoto } | { kind: 'rename' } | { kind: 'delete' } | null;

export default function LocalAlbumView({ albumId, onBack, onAddPhotos, onOpenPhoto, notify }: {
  albumId: string;
  onBack: () => void;
  onAddPhotos: () => void;
  onOpenPhoto: (photo: LocalPhoto) => void;
  notify: (msg: string) => void;
}) {
  const loadAlbum = useCallback(() => getAlbum(albumId), [albumId]);
  const loadPhotos = useCallback(() => albumPhotos(albumId), [albumId]);
  const [album, loadingAlbum] = useLocalData(loadAlbum, null as LocalAlbum | null);
  const [photos, loadingPhotos] = useLocalData(loadPhotos, [] as LocalPhoto[]);
  const [sheet, setSheet] = useState<Sheet>(null);

  if (!loadingAlbum && !album) {
    return (
      <div>
        <Header title="Álbum" onBack={onBack} />
        <p style={{ color: C.muted, fontSize: 14 }}>Este álbum ya no existe en el dispositivo.</p>
      </div>
    );
  }

  async function onPhotoAction(id: string, photo: LocalPhoto) {
    setSheet(null);
    try {
      if (id === 'ver') onOpenPhoto(photo);
      else if (id === 'portada') { await setAlbumCover(albumId, photo.id); notify('Portada cambiada.'); }
      else if (id === 'quitar') { await removePhotoFromAlbum(albumId, photo.id); notify('Foto quitada del álbum.'); }
    } catch (e) { notify(e instanceof Error ? e.message : 'No se pudo completar.'); }
  }

  return (
    <div>
      <Header title={album?.name ?? 'Álbum'} onBack={onBack}
        right={
          <button type="button" onClick={() => setSheet({ kind: 'rename' })} className="active:scale-95"
            style={{ color: C.muted, border: `1px solid ${C.line}`, borderRadius: 4, padding: 8 }} aria-label="Renombrar álbum">
            <Pencil size={14} />
          </button>
        } />

      <Card style={{ padding: '14px 16px', marginBottom: 16 }}>
        <div style={{ fontFamily: MONO, fontSize: 10, letterSpacing: '0.18em', color: C.red }}>LOCAL · SOLO EN ESTE DISPOSITIVO</div>
        <p className="mt-2" style={{ fontSize: 13, color: C.muted, lineHeight: 1.6 }}>
          Un álbum privado con fotos de tu galería. No se sincroniza con nadie; quitar una foto de aquí no la borra.
        </p>
      </Card>

      <Btn onClick={onAddPhotos} className="w-full flex items-center justify-center" style={{ gap: 9 }}>
        <ImagePlus size={17} /> Añadir fotos de la galería
      </Btn>

      <div className="mt-7">
        <div className="flex items-center mb-3" style={{ gap: 12 }}>
          <span style={{ fontFamily: DISPLAY, fontSize: 15, letterSpacing: '0.04em', color: C.ink }}>EN EL ÁLBUM</span>
          <div className="flex-1 kx-band" aria-hidden style={{ height: 2, opacity: 0.5 }} />
          <span style={{ fontFamily: MONO, fontSize: 10, letterSpacing: '0.1em', color: C.muted }}>
            {photos.length} {photos.length === 1 ? 'FOTO' : 'FOTOS'}
          </span>
        </div>
        {loadingPhotos ? <Loader2 size={20} className="animate-spin mx-auto my-8" style={{ color: C.muted }} />
          : photos.length === 0 ? (
            <p className="text-center" style={{ fontSize: 14, color: C.muted, padding: '24px 10px', border: `1px dashed ${C.line}`, borderRadius: 8 }}>
              Vacío: añade fotos de tu galería.
            </p>
          ) : <PhotoGrid photos={photos} onTap={(photo) => setSheet({ kind: 'photo', photo })} />}
      </div>

      <Btn variant="ghost" onClick={() => setSheet({ kind: 'delete' })} className="w-full mt-8 flex items-center justify-center"
        style={{ gap: 8, color: C.red, borderColor: C.redSoft }}>
        <Trash2 size={15} /> Eliminar álbum
      </Btn>

      {sheet?.kind === 'photo' && (
        <ChoiceSheet title="Foto" onClose={() => setSheet(null)}
          choices={[
            { id: 'ver', label: 'Ver foto' },
            { id: 'portada', label: 'Usar como portada', disabled: album?.coverPhotoId === sheet.photo.id },
            { id: 'quitar', label: 'Quitar del álbum', hint: 'Sigue en la galería', danger: true },
          ]}
          onChoose={(id) => void onPhotoAction(id, sheet.photo)} />
      )}

      {sheet?.kind === 'rename' && album && (
        <PromptSheet title="Renombrar álbum" label="Nuevo nombre" initial={album.name} onClose={() => setSheet(null)}
          onSubmit={async (name) => {
            try { await renameAlbum(albumId, name); setSheet(null); }
            catch (e) { notify(e instanceof Error ? e.message : 'No se pudo renombrar.'); }
          }} />
      )}

      {sheet?.kind === 'delete' && (
        <ConfirmSheet title="Eliminar álbum" action="Eliminar" danger onClose={() => setSheet(null)}
          message="Se eliminará el álbum. Tus fotos seguirán en la galería."
          onConfirm={async () => { await deleteAlbum(albumId); setSheet(null); notify('Álbum eliminado.'); onBack(); }} />
      )}
    </div>
  );
}
