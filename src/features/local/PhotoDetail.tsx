'use client';

/* --------------------------- detalle de foto -------------------------- *
 *  `PhotoDetailPage` de la app: la foto a pantalla completa con su receta y
 *  las cinco acciones — compartir, descargar, añadir a un álbum local, subir
 *  a un carrete compartido y eliminar del dispositivo.
 * --------------------------------------------------------------------- */

import React, { useCallback, useState } from 'react';
import { ChevronLeft, Download, FolderPlus, Loader2, Share2, Trash2, Upload } from 'lucide-react';
import { MONO, VISOR } from '@/features/ui/theme';
import { filmById, lensById, styleById } from '@/features/films/films';
import {
  addPhotosToAlbum, createAlbum, deletePhoto, getFile, getPhoto, listAlbums,
  type LocalAlbumSummary, type LocalPhoto,
} from './local-library';
import { downloadBlob, shareBlob } from './export';
import { describeUpload, type SharedTarget, type UploadSummary } from './shared-upload';
import { ChoiceSheet, ConfirmSheet, FULLSCREEN, PromptSheet, useLocalData, useLocalFile } from './ui';

type Sheet =
  | { kind: 'album'; albums: LocalAlbumSummary[] }
  | { kind: 'new-album' }
  | { kind: 'shared' }
  | { kind: 'confirm-shared'; target: SharedTarget }
  | { kind: 'delete' }
  | null;

const NEW_ALBUM = '__nuevo__';

export function describeRecipe(p: LocalPhoto): string {
  return `${filmById(p.filmId).name} · ${lensById(p.lensId).name} · ${styleById(p.styleId).name}`;
}

export default function PhotoDetail({ photoId, onBack, notify, sharedTargets, onUpload, onSignIn }: {
  photoId: string;
  onBack: () => void;
  notify: (msg: string) => void;
  /** Carretes con disparos libres; `null` si no hay sesión. */
  sharedTargets: SharedTarget[] | null;
  onUpload: (albumId: string, photoIds: string[]) => Promise<UploadSummary>;
  onSignIn: () => void;
}) {
  const loadPhoto = useCallback(() => getPhoto(photoId), [photoId]);
  const [photo, loading] = useLocalData(loadPhoto, null as LocalPhoto | null);
  const url = useLocalFile(photoId, 'foto');
  const [sheet, setSheet] = useState<Sheet>(null);
  const [busy, setBusy] = useState(false);

  const fileName = photo ? `ReelUs_${photo.id.replace(/-/g, '')}.${photo.ext}` : '';

  async function withBlob(action: (blob: Blob) => Promise<void> | void) {
    if (busy) return;
    setBusy(true);
    try {
      const blob = await getFile(photoId, 'foto');
      if (!blob) { notify('No se encuentra el archivo de esta foto.'); return; }
      await action(blob);
    } finally { setBusy(false); }
  }

  const share = () => withBlob(async (blob) => {
    const r = await shareBlob(blob, fileName);
    if (r === 'descargada') notify('Tu navegador no comparte archivos: la foto se ha descargado.');
  });
  const download = () => withBlob((blob) => { downloadBlob(blob, fileName); notify('Foto descargada.'); });

  async function openAlbums() {
    setSheet({ kind: 'album', albums: await listAlbums() });
  }

  async function addTo(albumId: string, name: string) {
    await addPhotosToAlbum(albumId, [photoId]);
    setSheet(null);
    notify(`Añadida a «${name}».`);
  }

  function openShared() {
    if (sharedTargets === null) { notify('Inicia sesión para compartir con tu gente.'); onSignIn(); return; }
    if (sharedTargets.length === 0) { notify('No tienes ningún carrete con disparos libres.'); return; }
    setSheet({ kind: 'shared' });
  }

  async function uploadTo(target: SharedTarget) {
    const summary = await onUpload(target.id, [photoId]);
    setSheet(null);
    notify(summary.subidas || summary.enCola || summary.fallidas ? describeUpload(summary) : 'Esta foto ya estaba en el carrete.');
  }

  async function remove() {
    await deletePhoto(photoId);
    setSheet(null);
    notify('Foto eliminada del dispositivo.');
    onBack();
  }

  if (!loading && !photo) {
    return (
      <div style={FULLSCREEN} className="items-center justify-center">
        <p style={{ color: VISOR.muted, fontSize: 14 }}>Esta foto ya no está en el dispositivo.</p>
        <button type="button" onClick={onBack} className="mt-5" style={{ color: VISOR.yellow, textDecoration: 'underline' }}>Volver</button>
      </div>
    );
  }

  const acciones = [
    { key: 'share', icon: <Share2 size={18} />, label: 'Compartir', onClick: share },
    { key: 'download', icon: <Download size={18} />, label: 'Descargar', onClick: download },
    { key: 'album', icon: <FolderPlus size={18} />, label: 'A un álbum', onClick: () => void openAlbums() },
    { key: 'shared', icon: <Upload size={18} />, label: 'A un carrete', onClick: openShared },
    { key: 'delete', icon: <Trash2 size={18} />, label: 'Eliminar', onClick: () => setSheet({ kind: 'delete' }), danger: true },
  ];

  return (
    <div style={{ ...FULLSCREEN, paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <div className="flex items-center" style={{ gap: 10, padding: '10px 12px' }}>
        <button type="button" onClick={onBack} aria-label="Volver" className="flex items-center justify-center active:scale-90"
          style={{ width: 40, height: 40, borderRadius: 5, color: VISOR.ink, border: `1px solid ${VISOR.line}` }}>
          <ChevronLeft size={20} />
        </button>
        {photo && (
          <div className="min-w-0">
            <div className="truncate" style={{ fontFamily: MONO, fontSize: 13, fontWeight: 700, color: VISOR.yellow, letterSpacing: '1.2px' }}>
              {filmById(photo.filmId).name}
            </div>
            <div className="truncate" style={{ fontSize: 11, color: VISOR.muted }}>
              {new Date(photo.createdAt).toLocaleString('es-ES', { dateStyle: 'full', timeStyle: 'short' })}
            </div>
          </div>
        )}
      </div>

      <div className="flex-1 flex items-center justify-center" style={{ minHeight: 0, padding: '0 8px' }}>
        {url ? <img src={url} alt="" className="max-w-full max-h-full" style={{ objectFit: 'contain' }} />
          : <Loader2 size={22} className="animate-spin" style={{ color: VISOR.muted }} />}
      </div>

      {photo && (
        <p className="text-center" style={{ fontFamily: MONO, fontSize: 10, color: VISOR.muted, lineHeight: 1.7, padding: '10px 16px 0' }}>
          {describeRecipe(photo)}<br />
          Intensidad {Math.round(photo.intensity * 100)} % · {photo.width}×{photo.height}
          {photo.hasOriginal ? ' · Original conservado' : ''}
        </p>
      )}

      <div className="grid grid-cols-5" style={{ gap: 6, padding: '12px 10px 14px' }}>
        {acciones.map((a) => (
          <button type="button" key={a.key} onClick={a.onClick} disabled={busy || !photo}
            className="flex flex-col items-center active:scale-95"
            style={{ gap: 6, padding: '10px 2px', borderRadius: 6, color: a.danger ? VISOR.red : VISOR.ink, opacity: busy ? 0.5 : 1 }}>
            {a.icon}
            <span style={{ fontFamily: MONO, fontSize: 9, letterSpacing: '0.06em', textTransform: 'uppercase' }}>{a.label}</span>
          </button>
        ))}
      </div>

      {sheet?.kind === 'album' && (
        <ChoiceSheet title="Añadir a álbum" onClose={() => setSheet(null)}
          choices={[
            ...sheet.albums.map((a) => ({ id: a.album.id, label: a.album.name, hint: a.count === 1 ? '1 foto' : `${a.count} fotos` })),
            { id: NEW_ALBUM, label: '＋ Nuevo álbum', hint: 'Privado, solo en este dispositivo' },
          ]}
          onChoose={(id) => {
            if (id === NEW_ALBUM) { setSheet({ kind: 'new-album' }); return; }
            const album = sheet.albums.find((a) => a.album.id === id);
            if (album) void addTo(album.album.id, album.album.name);
          }} />
      )}

      {sheet?.kind === 'new-album' && (
        <PromptSheet title="Nuevo álbum" label="Nombre del álbum" action="Crear y añadir" onClose={() => setSheet(null)}
          onSubmit={async (name) => {
            try {
              const album = await createAlbum(name);
              await addTo(album.id, album.name);
            } catch (e) { notify(e instanceof Error ? e.message : 'No se pudo crear el álbum.'); }
          }} />
      )}

      {sheet?.kind === 'shared' && sharedTargets && (
        <ChoiceSheet title="Subir a…" onClose={() => setSheet(null)}
          choices={sharedTargets.map((t) => ({ id: t.id, label: `${t.name} · #${t.code}`, hint: `Te quedan ${t.left}` }))}
          onChoose={(id) => {
            const target = sharedTargets.find((t) => t.id === id);
            if (target) setSheet({ kind: 'confirm-shared', target });
          }} />
      )}

      {sheet?.kind === 'confirm-shared' && (
        <ConfirmSheet title="Subir al carrete" action="Subir" onClose={() => setSheet(null)}
          message={<>La versión revelada (sin ubicación ni metadatos) cuenta como un disparo en «{sheet.target.name}» y la
            verá su gente al revelarse.</>}
          onConfirm={() => uploadTo(sheet.target)} />
      )}

      {sheet?.kind === 'delete' && (
        <ConfirmSheet title="Eliminar foto" action="Eliminar" danger onClose={() => setSheet(null)}
          message="Se eliminará de este dispositivo y de todos tus álbumes locales. Las copias ya subidas a un carrete no se ven afectadas."
          onConfirm={remove} />
      )}
    </div>
  );
}
