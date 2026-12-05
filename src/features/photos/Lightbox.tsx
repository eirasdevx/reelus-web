'use client';

/* --------------------------- mesa de luz ---------------------------- *
 *  El visor de la tira a pantalla completa. Las fotos reveladas se montan en
 *  una tira horizontal: se arrastra con el dedo y el fotograma de al lado
 *  asoma por el borde, como pasar negativos sobre el cristal.
 *
 *  Es un DIÁLOGO de verdad, no una capa encima: se anuncia como tal, el foco
 *  entra dentro al abrirse, el tabulador no se escapa a los botones de detrás
 *  —que están tapados pero seguían siendo alcanzables con teclado— y al cerrar
 *  el foco vuelve al fotograma desde el que se abrió.
 *
 *  El fotograma abierto se sigue por id, no por posición: mientras el visor
 *  está abierto pueden ir llegando URL firmadas de fotos anteriores y la tira
 *  crece por en medio. Con un índice, la foto saltaría sola.
 * -------------------------------------------------------------------- */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, Loader2, X } from 'lucide-react';
import { C, MONO, OVER_PHOTO, SCRIM } from '@/features/ui/theme';
import { pad } from '@/features/ui/primitives';
import { filmById, stampText } from '@/features/films/films';
import { renewPhotoUrl } from '@/services/supabase/repository';
import { logEvent } from '@/services/observability/log';
import type { Album, PhotoEntry } from '@/types/domain';

type Props = {
  album: Album;
  photos: Record<string, string>;
  thumbs?: Record<string, string>;
  startId: string;
  onClose: () => void;
  onNeedPhotos?: (entries: PhotoEntry[]) => void;
  onBrokenPhoto?: (entry: PhotoEntry, esMiniatura: boolean) => void;
  notify: (msg: string) => void;
};

/** El archivo detrás de una URL firmada, o null si ya no responde. */
async function fetchPhoto(url: string): Promise<Blob | null> {
  try {
    const res = await fetch(url);
    return res.ok ? await res.blob() : null;
  } catch {
    return null;
  }
}

/** La extensión real del archivo, para que lo guardado no mienta sobre su formato. */
function extensionOf(storagePath: string): string {
  return storagePath.match(/\.([A-Za-z0-9]+)$/)?.[1]?.toLowerCase() ?? 'jpg';
}

export default function Lightbox({ album, photos, thumbs = {}, startId, onClose, onNeedPhotos, onBrokenPhoto, notify }: Props) {
  // Basta con tener la miniatura para que el fotograma sea navegable: la foto
  // grande se pide al llegar a él.
  const shots = album.index.filter((e) => photos[e.id] || thumbs[e.id]);
  const [openId, setOpenId] = useState(startId);
  // `drag` es el desplazamiento del dedo y `dragging` distingue el arrastre en
  // curso —que sigue al dedo sin transición— del soltar, que sí se anima.
  const [drag, setDrag] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [saving, setSaving] = useState(false);
  const gesture = useRef<{ id: number; x: number; y: number; axis: 'x' | 'y' | null } | null>(null);
  const dragged = useRef(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);

  const pos = Math.max(0, shots.findIndex((e) => e.id === openId));
  const entry = shots[pos];
  // Número de fotograma en el carrete entero, no en lo que ya se ha descargado:
  // es el mismo que lleva escrito la casilla de la tira.
  const frame = entry ? album.index.findIndex((e) => e.id === entry.id) + 1 : 0;

  // La tira se recalcula dentro para no depender del array que se rehace en cada
  // render: así el atajo de teclado no se vuelve a suscribir sin motivo.
  const go = useCallback((step: number) => {
    setDrag(0);
    setOpenId((current) => {
      const list = album.index.filter((e) => photos[e.id] || thumbs[e.id]);
      const at = list.findIndex((e) => e.id === current);
      const next = list[Math.min(list.length - 1, Math.max(0, at + step))];
      return next ? next.id : current;
    });
  }, [album.index, photos, thumbs]);

  /* Las firmas de las fotos grandes se piden a medida que se llega a ellas.
   *
   * Antes se firmaban las treinta al abrir el carrete, se mirasen o no: una
   * respuesta larga de URL que casi siempre se tiraba, y que además llenaba la
   * caché de firmas y forzaba a volver a firmar en la visita siguiente. Aquí se
   * pide la del fotograma abierto y la de sus dos vecinos, que son las que se
   * van a ver de verdad. */
  useEffect(() => {
    const faltan = shots
      .filter((_, i) => Math.abs(i - pos) <= 1)
      .filter((shot) => !photos[shot.id]);
    if (faltan.length) onNeedPhotos?.(faltan);
    // `shots` se rehace en cada render; lo que decide de verdad es dónde estamos.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pos, openId, album.index.length]);

  /* Teclado: Escape cierra, las flechas pasan fotograma y el tabulador se queda
   * DENTRO del diálogo. Sin la última parte, tabular desde aquí llevaba el foco
   * a los botones de la pantalla de detrás, que no se ven: con lector de
   * pantalla o con teclado, el visor se convertía en una trampa. */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { onClose(); return; }
      if (e.key === 'ArrowLeft') { go(-1); return; }
      if (e.key === 'ArrowRight') { go(1); return; }
      if (e.key !== 'Tab') return;

      const root = dialogRef.current;
      if (!root) return;
      const focusables = root.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      );
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || !root.contains(active))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, onClose]);

  /* El foco entra al abrir y VUELVE a donde estaba al cerrar: quien abrió el
   * fotograma número siete con el teclado se lo encuentra otra vez enfocado, en
   * vez de acabar al principio de la página. */
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    return () => { opener?.focus?.(); };
  }, []);

  // Sin esto el arrastre vertical movería la página que hay detrás del visor.
  // Va en su propio efecto: si se colara en el de arriba, cada resuscripción
  // guardaría como valor "anterior" el `hidden` que acaba de poner.
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previous; };
  }, []);

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    // El aviso de "esto ha sido un arrastre" se limpia al empezar el gesto, no al
    // leerlo: si el dedo se levanta sobre la foto, el click no llega a burbujear.
    dragged.current = false;
    gesture.current = { id: e.pointerId, x: e.clientX, y: e.clientY, axis: null };
  }
  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const g = gesture.current;
    if (!g || g.id !== e.pointerId) return;
    const dx = e.clientX - g.x;
    const dy = e.clientY - g.y;
    // Hasta que no se sabe si el gesto va en horizontal no se mueve nada: así un
    // toque para cerrar no arrastra la tira un píxel.
    if (!g.axis) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      g.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
    }
    if (g.axis !== 'x') return;
    dragged.current = true;
    setDragging(true);
    // En los extremos la tira se resiste: se nota que ya no hay más fotograma.
    const edge = (dx > 0 && pos === 0) || (dx < 0 && pos === shots.length - 1);
    setDrag(edge ? dx * 0.28 : dx);
  }
  function onPointerUp(e: React.PointerEvent<HTMLDivElement>) {
    const g = gesture.current;
    gesture.current = null;
    setDragging(false);
    if (!g) { setDrag(0); return; }
    const dx = e.clientX - g.x;
    const threshold = Math.min(90, (e.currentTarget.clientWidth || 320) * 0.18);
    if (g.axis === 'x' && Math.abs(dx) > threshold) go(dx < 0 ? 1 : -1);
    else setDrag(0);
  }

  /* Guardar de verdad, sin pestañas intermedias. El enlace firmado es de otro
   * origen y ahí el atributo `download` no se respeta: el navegador abriría la
   * foto en vez de bajarla. Se trae el archivo, se convierte en blob del propio
   * origen y ese sí se descarga solo.
   *
   * La firma dura un día: si el visor lleva mucho rato abierto, el primer
   * intento falla y se pide una firma nueva antes de rendirse. */
  async function save() {
    if (!entry || saving) return;
    setSaving(true);
    const name = `reelus-${album.code}-${pad(frame)}.${extensionOf(entry.storagePath)}`;
    // Fuera del try: el respaldo del catch necesita la URL que se llegó a tener.
    let url: string | null = photos[entry.id] || null;
    let href: string | null = null;
    try {
      // Se guarda la foto grande, no la miniatura que se esté enseñando: si
      // todavía no está firmada, se firma ahora.
      if (!url) url = await renewPhotoUrl(entry.storagePath);
      if (!url) throw new Error('sin firma');
      let blob = await fetchPhoto(url);
      if (!blob) {
        const fresh = await renewPhotoUrl(entry.storagePath);
        blob = fresh ? await fetchPhoto(fresh) : null;
      }
      if (!blob) throw new Error('descarga fallida');
      href = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = href;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      notify(`Guardada como ${name}`);
    } catch {
      logEvent('signed_url_failed', { paso: 'descarga' });
      if (url) window.open(url, '_blank', 'noopener,noreferrer');
      notify('No se pudo descargar sola: se ha abierto para guardarla a mano.');
    } finally {
      setSaving(false);
      /* Revocar en el acto corta la descarga en algunos navegadores, pero no
       * revocar deja la foto entera retenida en memoria hasta recargar la
       * página. Un minuto es de sobra para que la descarga arranque. */
      if (href) setTimeout(() => URL.revokeObjectURL(href as string), 60_000);
    }
  }

  if (!entry) return null;

  return (
    <div ref={dialogRef} className="fixed inset-0 flex flex-col"
      role="dialog" aria-modal="true" aria-label={`Fotograma ${frame} de ${album.index.length}`}
      style={{ background: SCRIM, zIndex: 70, touchAction: 'none' }}
      onClick={() => { if (!dragged.current) onClose(); }}>

      <div className="flex items-center justify-between shrink-0"
        style={{ padding: '14px 16px', paddingTop: 'max(14px, env(safe-area-inset-top))' }}>
        <span style={{ fontFamily: MONO, fontSize: 11, letterSpacing: '0.18em', color: 'rgba(237,226,206,0.6)' }}>
          FOTOGRAMA {pad(frame)} / {pad(album.total || album.index.length)}
        </span>
        <button type="button" ref={closeRef} onClick={onClose} aria-label="Cerrar" className="active:scale-90"
          style={{ color: 'rgba(237,226,206,0.75)', padding: 4 }}>
          <X size={22} />
        </button>
      </div>

      <div className="relative flex-1 overflow-hidden"
        onPointerDown={onPointerDown} onPointerMove={onPointerMove}
        onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
        <div className="flex h-full" style={{
          transform: `translate3d(calc(${-pos * 100}% + ${drag}px), 0, 0)`,
          transition: dragging ? 'none' : 'transform .34s cubic-bezier(.22,.61,.36,1)',
          willChange: 'transform',
        }}>
          {shots.map((shot, i) => {
            /* Solo el fotograma abierto y sus dos vecinos cargan la foto de
               verdad; el resto espera con su miniatura. Abrir el visor bajaba
               antes las treinta fotos de golpe, se mirasen o no. `loading` no
               vale aquí: la tira se mueve con transform y el navegador no lo
               cuenta como entrar en pantalla. */
            const grande = photos[shot.id];
            const mini = thumbs[shot.id];
            const src = Math.abs(i - pos) <= 1 ? (grande || mini) : (mini || grande);
            return (
              <div key={shot.id} className="shrink-0 w-full h-full flex items-center justify-center"
                style={{ padding: '0 14px' }}>
                <img src={src} alt={`Fotografía de ${shot.name}`} draggable={false} decoding="async"
                  onClick={(e) => e.stopPropagation()}
                  /* Se renueva la firma de lo que se llegó a pintar, que según
                     la distancia al fotograma abierto es una o la otra. */
                  onError={() => onBrokenPhoto?.(shot, src !== grande)}
                  style={{
                    maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', borderRadius: 3,
                    userSelect: 'none', WebkitUserSelect: 'none',
                  }} />
              </div>
            );
          })}
        </div>

        {/* Flechas para quien mire desde un ratón: el dedo ya tiene el arrastre. */}
        {shots.length > 1 && ([[-1, ChevronLeft, 'Anterior'], [1, ChevronRight, 'Siguiente']] as const).map(([step, Icono, label]) => {
          const dead = step < 0 ? pos === 0 : pos === shots.length - 1;
          return (
            <button type="button" key={label} aria-label={label} disabled={dead}
              onClick={(e) => { e.stopPropagation(); go(step); }}
              className="absolute"
              style={{
                top: '50%', [step < 0 ? 'left' : 'right']: 10, transform: 'translateY(-50%)',
                background: OVER_PHOTO, borderRadius: '50%', padding: 9,
                color: '#EDE2CE', opacity: dead ? 0.18 : 0.85,
                transition: 'opacity .2s', pointerEvents: dead ? 'none' : 'auto',
              }}>
              <Icono size={20} />
            </button>
          );
        })}
      </div>

      <div className="shrink-0 flex flex-col items-center" onClick={(e) => e.stopPropagation()}
        style={{ gap: 14, padding: '16px 18px', paddingBottom: 'max(18px, env(safe-area-inset-bottom))' }}>
        <span className="text-center" style={{ fontFamily: MONO, fontSize: 11, color: 'rgba(237,226,206,0.55)', lineHeight: 1.6 }}>
          {[
            entry.name.toUpperCase(),
            filmById(entry.film).name.toUpperCase(),
            // Con el carrete sin fecha no hay marca que enseñar aquí tampoco.
            stampText(entry.capturedAt, album.dateStamp),
          ].filter(Boolean).join(' · ')}
        </span>

        <div className="flex items-center" style={{ gap: 14 }}>
          {/* Los puntos solo caben en carretes cortos; en los largos ya está el
              número de fotograma arriba. */}
          {shots.length > 1 && shots.length <= 12 && (
            <div className="flex items-center" style={{ gap: 5 }}>
              {shots.map((shot, i) => (
                <span key={shot.id} style={{
                  width: i === pos ? 16 : 5, height: 5, borderRadius: 3,
                  background: i === pos ? C.yellow : 'rgba(237,226,206,0.28)',
                  transition: 'width .25s, background .25s',
                }} />
              ))}
            </div>
          )}
          <button type="button" onClick={save} disabled={saving} className="flex items-center active:scale-95"
            style={{
              gap: 7, fontFamily: MONO, fontSize: 11, letterSpacing: '0.12em',
              color: C.onYellow, background: C.yellow, border: `1px solid ${C.yellow}`,
              borderRadius: 4, padding: '9px 14px', opacity: saving ? 0.6 : 1,
              cursor: saving ? 'wait' : 'pointer',
            }}>
            {saving ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
            {saving ? 'GUARDANDO' : 'GUARDAR'}
          </button>
        </div>
      </div>
    </div>
  );
}
