'use client';

/* ---------------------------- el carrete ----------------------------- *
 *  La ficha, la gente, el estado del revelado y la tira de negativos.
 *
 *  LA TIRA VA PAGINADA. `album.index` es solo el principio del carrete —los
 *  primeros cuarenta fotogramas—, y el resto se pide al llegar. Los contadores
 *  NO se calculan sobre esa lista: vienen sumados de Postgres, o el carrete
 *  diría "40 disparos" en uno de trescientos.
 *
 *  LA GALERÍA PIDE MINIATURAS. Las casillas se pintan a poco más de cien
 *  píxeles: bajar ahí la foto de 960 era pagar dieciséis veces los bytes para
 *  enseñarlos a un sexto de tamaño. La grande se pide al abrir la mesa de luz,
 *  y solo la del fotograma al que se llega.
 * --------------------------------------------------------------------- */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import {
  Calendar, Camera, Check, Copy, Film, Hourglass, ImagePlus, Loader2, Lock, Pencil, Share2, Sparkles, Users,
} from 'lucide-react';
import { C, DISPLAY, MONO } from '@/features/ui/theme';
import { Avatar, Barra, Btn, Card, Countdown, Header, Sprockets, fmtDate, listNames, pad } from '@/features/ui/primitives';
import ErrorBoundary from '@/features/ui/ErrorBoundary';
import { OfertaAvisos } from '@/features/push/AvisosPush';
import { FREE_GRADIENT, filmById, stampText } from '@/features/films/films';
import { albumStatus } from './album-status';
import { photoUrlsFor, renewPhotoUrl, thumbPathFor } from '@/services/supabase/repository';
import type { PendingPhoto } from '@/features/photos/photo-queue';
import { shareText } from '@/features/local/export';
import type { Album, Identity, PhotoEntry } from '@/types/domain';

/* La mesa de luz solo hace falta al tocar un fotograma: su código —gestos,
 * descarga, diálogo accesible— no tiene por qué viajar en la carga inicial. */
const Lightbox = dynamic(() => import('@/features/photos/Lightbox'), { ssr: false });

type Props = {
  album: Album;
  me: Identity;
  notify: (msg: string) => void;
  onBack: () => void;
  onShoot: () => void;
  onEdit: () => void;
  onRevealNow: () => void | Promise<void>;
  onLoadMore: () => Promise<void>;
  /** Subir fotos de la galería del dispositivo (selector), como en la app. */
  onAddFromGallery?: () => void;
  /** Fotos de este carrete guardadas en el dispositivo y aún sin subir. */
  pending: PendingPhoto[];
};

/** Cada cuánto se comprueba si el carrete ya ha cambiado de estado. */
const STATUS_TICK = 10_000;

/**
 * REVELAR ANTES DE TIEMPO, EN DOS PASOS.
 *
 * Es lo único de esta pantalla que no se puede deshacer: cierra el carrete para
 * todo el mundo, y quien no hubiera disparado se queda sin hacerlo. Antes era un
 * texto subrayado que revelaba el álbum entero al primer toque —y a un dedo
 * gordo le pasa una vez—, así que ahora es un botón de verdad y pide confirmar,
 * con el mismo patrón que eliminar el carrete: el aviso sustituye al botón en su
 * sitio, con lo que va a pasar escrito y con la salida a la izquierda.
 */
function RevelarAhora({ esperando, faltan, total, onConfirm }: {
  esperando: boolean; faltan: string; total: number; onConfirm: () => void | Promise<void>;
}) {
  const [confirmar, setConfirmar] = useState(false);
  const [revelando, setRevelando] = useState(false);

  async function revelar() {
    setRevelando(true);
    try { await onConfirm(); } finally { setRevelando(false); }
  }

  if (!confirmar) {
    return (
      <Btn variant="ghost" onClick={() => setConfirmar(true)}
        className="w-full mt-5 flex items-center justify-center"
        style={{ gap: 8, color: C.yellowInk, borderColor: C.amberGhost }}>
        <Sparkles size={15} /> {esperando ? 'Revelar igualmente' : 'Cerrar y revelar ahora'}
      </Btn>
    );
  }

  return (
    <div className="mt-5" style={{
      background: C.bg, border: `1px solid ${C.amber}`, borderRadius: 5, padding: 16,
    }}>
      <div className="flex items-center" style={{ gap: 8 }}>
        <Sparkles size={14} style={{ color: C.amber, flexShrink: 0 }} />
        <span style={{ fontFamily: MONO, fontSize: 10, letterSpacing: '0.16em', color: C.amber }}>
          ¿REVELAR EL CARRETE?
        </span>
      </div>
      <p className="mt-3" style={{ fontSize: 13, color: C.ink, lineHeight: 1.6 }}>
        {esperando
          ? `Se revela sin esperar a ${faltan}, que se queda fuera: ya no podrá subir nada.`
          : 'El carrete se cierra ahora mismo: nadie podrá disparar más, ni tú.'}
        {' '}
        {total === 0
          ? 'Además está vacío, así que se revelaría sin una sola foto.'
          : `Las ${total} fotos se ven de golpe para todo el mundo.`}
        {' '}Esto no se puede deshacer.
      </p>
      <div className="flex mt-5" style={{ gap: 10 }}>
        <Btn variant="ghost" onClick={() => setConfirmar(false)} disabled={revelando} className="flex-1">
          Cancelar
        </Btn>
        <Btn onClick={revelar} disabled={revelando} className="flex-1">
          {revelando ? 'Revelando…' : 'Sí, revelar'}
        </Btn>
      </div>
    </div>
  );
}

export default function AlbumView({ album, me, onBack, onShoot, onEdit, onRevealNow, onLoadMore, onAddFromGallery, pending, notify }: Props) {
  const [copied, setCopied] = useState(false);
  const [photos, setPhotos] = useState<Record<string, string>>({});
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [loadingCount, setLoadingCount] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [lightbox, setLightbox] = useState<string | null>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  /* El reloj solo decide si ya se ha pasado la fecha de revelado: mirarlo cada
   * diez segundos basta. Con un tic por segundo, esta pantalla entera —ficha,
   * miembros y las treinta casillas de la tira— se repintaba sesenta veces por
   * minuto sin que hubiera cambiado nada. La cuenta atrás sí va al segundo,
   * pero dentro de su propio componente. */
  const [tick, setTick] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setTick(Date.now()), STATUS_TICK);
    return () => clearInterval(id);
  }, []);

  const st = albumStatus(album, me, tick);
  const isOwner = album.ownerUid === me.uid;
  const members = album.members || [];
  const restantes = Math.max(0, (album.total ?? 0) - album.index.length);

  useEffect(() => () => { if (copyTimer.current) clearTimeout(copyTimer.current); }, []);

  /**
   * Firma solo lo que la tira va a pintar: las miniaturas.
   *
   * Las firmas de la página se piden juntas, en una sola petición: antes era
   * una por foto, treinta seguidas cada vez que se entraba al carrete. Firmar no
   * descarga nada —los bytes solo viajan cuando un <img> usa la URL—, pero la
   * respuesta con las URL sí cuenta, y se firmaban las dos versiones de cada
   * foto: la miniatura para la casilla y la grande por si acaso.
   *
   * Las fotos anteriores a las miniaturas no tienen archivo que firmar, así que
   * la segunda vuelta recoge las que se quedaron sin URL y firma su versión
   * grande. En un carrete moderno esa segunda petición no llega a salir.
   */
  useEffect(() => {
    // Sin derecho a mirar no se piden URL: el almacenamiento tampoco las firmaría.
    if (!st.canSeePhotos) return;
    let cancelled = false;
    (async () => {
      const pendientes = album.index.filter((p) => p.storagePath && !photos[p.id] && !thumbs[p.id]);
      if (!pendientes.length) return;
      setLoadingCount(pendientes.length);

      const miniaturas = await photoUrlsFor(pendientes.map((p) => thumbPathFor(p.storagePath)));
      if (cancelled) return;
      setThumbs((prev) => {
        const next = { ...prev };
        for (const p of pendientes) {
          const url = miniaturas[thumbPathFor(p.storagePath)];
          if (url) next[p.id] = url;
        }
        return next;
      });

      const sinMiniatura = pendientes.filter((p) => !miniaturas[thumbPathFor(p.storagePath)]);
      if (sinMiniatura.length) {
        const grandes = await photoUrlsFor(sinMiniatura.map((p) => p.storagePath));
        if (cancelled) return;
        setPhotos((prev) => {
          const next = { ...prev };
          for (const p of sinMiniatura) if (grandes[p.storagePath]) next[p.id] = grandes[p.storagePath];
          return next;
        });
      }
      if (!cancelled) setLoadingCount(0);
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st.canSeePhotos, album.id, album.index.length]);

  /**
   * Las fotos que todavía están en el dispositivo se ven igual.
   *
   * Se pintan desde su propio blob, sin pasar por la red, y con la marca de
   * "pendiente". Los object URL se revocan al cambiar la lista: son fotos
   * enteras retenidas en memoria, y en un móvil justo eso se nota.
   */
  const localUrls = useMemo(() => {
    const urls: Record<string, string> = {};
    for (const item of pending) {
      // La miniatura si la hay: la foto grande completa en memoria por cada
      // pendiente sería el camino más corto a quedarse sin ella.
      const source = item.thumbBlob ?? item.blob;
      if (source) urls[item.clientCaptureId] = URL.createObjectURL(source);
    }
    return urls;
  }, [pending]);

  useEffect(() => () => {
    for (const url of Object.values(localUrls)) URL.revokeObjectURL(url);
  }, [localUrls]);

  /** La mesa de luz pide la foto grande del fotograma al que se llega. */
  const needPhotos = useCallback(async (entries: PhotoEntry[]) => {
    const paths = entries.map((e) => e.storagePath).filter(Boolean);
    if (!paths.length) return;
    const urls = await photoUrlsFor(paths);
    setPhotos((prev) => {
      const next = { ...prev };
      for (const e of entries) if (urls[e.storagePath]) next[e.id] = urls[e.storagePath];
      return next;
    });
  }, []);

  /**
   * Una firma muerta deja la casilla en blanco y ahí se queda para siempre.
   *
   * Al fallar la carga se pide una firma nueva y se repinta con ella, UNA sola
   * vez por archivo y visita: si lo que falta es el archivo —y no la firma—
   * reintentar sin freno sería una rueda infinita de peticiones. El cupo se
   * reinicia al salir del carrete, que es cuando este componente desaparece con
   * su referencia.
   *
   * No hay riesgo de volver a descargar algo ya cacheado: el Service Worker
   * sirve las fotos de su caché ANTES de mirar la red, así que si el <img>
   * llegó a fallar es que esos bytes no estaban guardados.
   */
  const reintentadas = useRef(new Set<string>());
  const onBrokenPhoto = useCallback(async (entry: PhotoEntry, esMiniatura: boolean) => {
    const path = esMiniatura ? thumbPathFor(entry.storagePath) : entry.storagePath;
    if (!path || reintentadas.current.has(path)) return;
    reintentadas.current.add(path);
    const url = await renewPhotoUrl(path);
    if (!url) return;
    const guardar = esMiniatura ? setThumbs : setPhotos;
    guardar((prev) => ({ ...prev, [entry.id]: url }));
  }, []);

  function copyCode() {
    const done = () => {
      setCopied(true);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 1800);
    };
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(album.code).then(done).catch(() => notify(`Código: ${album.code}`));
    } else notify(`Código: ${album.code}`);
  }

  /** El código por la hoja de compartir del sistema; sin ella, se copia. Vale igual en la web y en la app. */
  async function shareCode() {
    const ok = await shareText(
      `Únete a mi carrete «${album.name}». Código: ${album.code}
Entra con ese código desde la app ReelUs o desde la web.`,
      'Carrete compartido',
    );
    if (!ok) copyCode();
  }

  async function loadMore() {
    if (loadingMore) return;
    setLoadingMore(true);
    try { await onLoadMore(); }
    finally { setLoadingMore(false); }
  }

  /* Casillas vacías solo mientras el carrete esté por debajo de seis: es lo que
   * da la sensación de "carrete a medias" sin inventar huecos en uno largo. */
  const huecos = Math.max(0, 6 - album.index.length - pending.length);

  /* El rótulo y los disparos que quedan van por separado: el botón enseña la
   * acción en grande y la cuenta en pequeño justo debajo. Antes iban en la
   * misma línea separados por un punto, y en un móvil estrecho la línea se
   * partía por donde le apetecía. */
  const shootLabel = st.canShoot ? 'Disparar'
    : st.left <= 0 ? 'Has gastado tu carrete'
    : 'El carrete está cerrado';

  return (
    <div>
      <Header title={album.name} onBack={onBack}
        right={
          <div className="flex items-center" style={{ gap: 8 }}>
            {isOwner && (
              <button type="button" onClick={onEdit} className="active:scale-95"
                style={{ color: C.muted, border: `1px solid ${C.line}`, borderRadius: 4, padding: 8 }}
                aria-label="Editar ficha">
                <Pencil size={14} />
              </button>
            )}
            <button type="button" onClick={copyCode} className="flex items-center active:scale-95"
              aria-label={`Copiar el código ${album.code}`}
              style={{
                gap: 7, fontFamily: MONO, fontSize: 12, letterSpacing: '0.14em', color: C.yellowInk,
                border: `1px solid ${C.line}`, borderRadius: 4, padding: '7px 11px', flexShrink: 0,
              }}>
              {album.code}{copied ? <Check size={13} /> : <Copy size={13} />}
            </button>
          </div>
        } />

      {/* ficha del álbum */}
      <Card>
        {album.cover && (
          <div style={{ height: 158 }}>
            {/* La portada está arriba del todo: cargarla en diferido solo
                conseguiría que apareciera tarde. */}
            <img src={album.cover} alt="" decoding="async" className="w-full h-full" style={{ objectFit: 'cover' }} />
          </div>
        )}

        <div style={{ padding: 20 }}>
          {album.description && (
            <p style={{ fontSize: 14, color: C.ink, lineHeight: 1.65, opacity: 0.88 }}>{album.description}</p>
          )}

          <div className="grid grid-cols-2 mt-5"
            style={{ gap: 1, background: C.line, border: `1px solid ${C.line}`, borderRadius: 5, overflow: 'hidden' }}>
            {([
              [members.length, members.length === 1 ? 'PERSONA' : 'PERSONAS'],
              [st.total, 'DISPAROS EN TOTAL'],
            ] as [string | number, string][]).map(([v, l]) => (
              <div key={l} style={{ background: C.card, padding: '13px 8px', textAlign: 'center' }}>
                <div style={{ fontFamily: MONO, fontSize: 20, color: C.ink, fontWeight: 700 }}>{v}</div>
                <div style={{ fontFamily: MONO, fontSize: 8, letterSpacing: '0.16em', color: C.muted, marginTop: 5 }}>{l}</div>
              </div>
            ))}
          </div>

          {/* Tu carrete sale del bloque de cifras y se queda solo con su barra:
              es el único número sobre el que se puede hacer algo. */}
          <div className="mt-3" style={{ background: C.card, border: `1px solid ${C.line}`, borderRadius: 5, padding: '13px 14px' }}>
            <div className="flex items-baseline justify-between mb-3" style={{ gap: 10 }}>
              <span style={{ fontFamily: MONO, fontSize: 9, letterSpacing: '0.16em', color: C.muted }}>TU CARRETE</span>
              <span style={{ fontFamily: MONO, fontSize: 13, color: st.left <= 0 ? C.red : C.ink }}>
                {st.mine}<span style={{ color: C.muted }}>/{album.limit}</span>
              </span>
            </div>
            <Barra value={st.mine} max={album.limit} />
          </div>

          {/* Las reglas del carrete, todas con el mismo formato: quien entra
              nuevo tiene que poder leer de un tirón qué pasa aquí. */}
          <div className="flex flex-col mt-4" style={{ gap: 9 }}>
            <div className="flex items-center" style={{ gap: 10, fontFamily: MONO, fontSize: 11, color: C.muted }}>
              <div style={{
                width: 15, height: 15, borderRadius: 3, flexShrink: 0,
                background: album.film === 'libre' ? FREE_GRADIENT : filmById(album.film).gradient,
              }} />
              {album.film === 'libre' ? 'Película libre en cada disparo' : `Película fija: ${filmById(album.film).name}`}
            </div>
            {([
              [Calendar, st.datePassed ? `Cerrado el ${fmtDate(album.revealAt)}` : `Se cierra el ${fmtDate(album.revealAt)}`, C.muted],
              [Users, st.allowIncomplete ? 'Se revela aunque falte gente' : 'Espera a que dispare todo el mundo', C.muted],
              [Lock, st.requireShot ? 'Hay que aportar para mirar' : 'Todo el mundo ve el revelado', st.requireShot ? C.amber : C.muted],
              [Calendar, album.dateStamp === 'ninguno' ? 'Las fotos salen sin fecha'
                : album.film !== 'libre' && !filmById(album.film).dateStamp ? 'Esta película no graba fecha'
                : `Fecha grabada (películas con fecha): ${stampText(tick, album.dateStamp)}`, C.muted],
            ] as const).map(([Icono, texto, color]) => (
              <div key={texto} className="flex items-center" style={{ gap: 10, fontFamily: MONO, fontSize: 11, color }}>
                <Icono size={13} style={{ flexShrink: 0 }} />
                {texto}
              </div>
            ))}
          </div>
        </div>

        <div style={{ borderTop: `1px solid ${C.line}`, padding: '16px 20px' }}>
          <div style={{ fontFamily: MONO, fontSize: 10, letterSpacing: '0.2em', color: C.muted, marginBottom: 12 }}>
            EN ESTE CARRETE
          </div>
          <div className="flex flex-col" style={{ gap: 10 }}>
            {members.map((m) => {
              const count = st.counts[m.uid] || 0;
              return (
                <div key={m.uid} className="flex items-center" style={{ gap: 11 }}>
                  <Avatar uid={m.uid} name={m.name} dim={count === 0} />
                  <div className="flex-1 min-w-0">
                    <div className="truncate" style={{ fontSize: 14, opacity: count === 0 ? 0.7 : 1 }}>
                      {m.name}{m.uid === me.uid && <span style={{ color: C.muted }}> · tú</span>}
                    </div>
                    {m.uid === album.ownerUid && (
                      <div style={{ fontFamily: MONO, fontSize: 9, letterSpacing: '0.14em', color: C.amber, marginTop: 2 }}>
                        CREÓ EL CARRETE
                      </div>
                    )}
                  </div>
                  <div style={{ fontFamily: MONO, fontSize: 12, color: count === 0 ? C.amber : count >= album.limit ? C.red : C.muted }}>
                    {count === 0 ? 'SIN DISPARAR' : `${count}/${album.limit}`}
                  </div>
                </div>
              );
            })}
          </div>
          <p className="mt-4" style={{ fontSize: 12, color: C.muted, lineHeight: 1.6 }}>
            Comparte el código <span style={{ fontFamily: MONO, color: C.yellowInk }}>{album.code}</span> para
            que se sume más gente. Cada persona trae su propio carrete de {album.limit}.
          </p>
          <Btn variant="ghost" onClick={() => void shareCode()} className="w-full mt-4 flex items-center justify-center" style={{ gap: 8 }}>
            <Share2 size={14} /> Compartir el código
          </Btn>
        </div>
      </Card>

      {/* estado del revelado */}
      <Card className="mt-4" style={{ padding: 20 }}
        accent={st.revealed ? C.yellow : st.datePassed ? C.amber : C.red}>
        {st.revealed && !st.canSeePhotos ? (
          <>
            <div className="flex items-center" style={{ gap: 9 }}>
              <Lock size={15} style={{ color: C.amber }} />
              <span style={{ fontFamily: MONO, fontSize: 11, letterSpacing: '0.2em', color: C.amber }}>REVELADO, PERO CERRADO PARA TI</span>
            </div>
            <p className="mt-4" style={{ fontSize: 14, color: C.ink, lineHeight: 1.6, opacity: 0.9 }}>
              Este carrete pide aportar para mirar: hay {st.total} fotos, pero no verás ninguna
              hasta que subas la tuya.
            </p>
            <p className="mt-3" style={{ fontSize: 12, color: C.muted, lineHeight: 1.6 }}>
              {st.canShoot
                ? 'Te queda carrete: una sola foto abre el álbum entero.'
                : 'El carrete ya está cerrado, así que esta puerta no se abre. Habla con quien lo creó.'}
            </p>
          </>
        ) : st.revealed ? (
          <>
            <div className="flex items-center" style={{ gap: 9 }}>
              <Film size={16} style={{ color: C.yellowInk }} />
              <span style={{ fontFamily: MONO, fontSize: 11, letterSpacing: '0.2em', color: C.yellowInk }}>CARRETE REVELADO</span>
            </div>
            <p className="mt-3" style={{ fontSize: 14, color: C.muted, lineHeight: 1.6 }}>
              {st.total} fotos ya en la mesa de luz.
              {loadingCount > 0 && ` Sacando ${loadingCount} del líquido…`}
            </p>
          </>
        ) : st.datePassed ? (
          <>
            <div className="flex items-center" style={{ gap: 9 }}>
              <Hourglass size={15} style={{ color: C.amber }} />
              <span style={{ fontFamily: MONO, fontSize: 11, letterSpacing: '0.2em', color: C.amber }}>ESPERANDO</span>
            </div>
            <p className="mt-4" style={{ fontSize: 14, color: C.ink, lineHeight: 1.6, opacity: 0.9 }}>
              El carrete se cerró, pero este álbum no se revela hasta que dispare todo el mundo.
              Falta {listNames(st.missing)}.
            </p>
            {st.inGrace && (
              <p className="mt-3" style={{ fontSize: 13, color: C.amber, lineHeight: 1.6 }}>
                Eres quien falta: tienes prórroga para subir al menos una foto y desbloquear el álbum.
              </p>
            )}
            {isOwner && (
              <RevelarAhora esperando faltan={listNames(st.missing)} total={st.total} onConfirm={onRevealNow} />
            )}
          </>
        ) : (
          <>
            <div className="flex items-center" style={{ gap: 9 }}>
              <Lock size={15} style={{ color: C.red }} />
              <span style={{ fontFamily: MONO, fontSize: 11, letterSpacing: '0.2em', color: C.red }}>SIN REVELAR</span>
            </div>
            <div className="mt-5"><Countdown target={album.revealAt} big /></div>
            <p className="mt-5" style={{ fontSize: 13, color: C.muted, lineHeight: 1.6 }}>
              A esa hora el carrete se cierra y se ve todo de golpe. Hasta entonces nadie ve nada,
              ni siquiera quien disparó.
            </p>
            {isOwner && (
              <RevelarAhora esperando={false} faltan={listNames(st.missing)} total={st.total} onConfirm={onRevealNow} />
            )}
          </>
        )}
      </Card>

      {/* EL AVISO SE OFRECE AQUÍ Y SOLO MIENTRAS EL CARRETE SIGA CERRADO.
          Revelado ya no hay nada que avisar, y el permiso de notificaciones se
          pide una vez en la vida: gastarlo donde la pregunta no se explica sola
          es dejar a esa persona sin avisos para siempre. Justo debajo de la
          cuenta atrás sí se explica sola. */}
      {!st.revealed && <OfertaAvisos notify={notify} />}

      {/* DISPARAR es lo único que se viene a hacer aquí, así que se ve como el
          botón amarillo de la cámara: alto, con su relieve y con los disparos
          que quedan escritos debajo del rótulo, no dentro. */}
      <Btn onClick={onShoot} disabled={!st.canShoot} className="w-full mt-4 flex items-center justify-center"
        style={{ gap: 11, padding: '18px 20px', fontSize: 15 }}>
        <Camera size={19} />
        <span className="flex flex-col items-start">
          {shootLabel}
          {st.canShoot && (
            <span style={{ fontFamily: MONO, fontSize: 10, letterSpacing: '0.12em', opacity: 0.7, textTransform: 'none' }}>
              te quedan {st.left}
            </span>
          )}
        </span>
      </Btn>

      {/* Lo que ya tienes en la galería del dispositivo también puede entrar,
          foto a foto y por decisión tuya: cuenta como disparo. */}
      {onAddFromGallery && st.canShoot && (
        <Btn variant="ghost" onClick={onAddFromGallery} className="w-full mt-3 flex items-center justify-center" style={{ gap: 9 }}>
          <ImagePlus size={16} /> Subir desde mi galería
        </Btn>
      )}

      {/* tira de negativos */}
      <div className="mt-8">
        <div className="flex items-center mb-3" style={{ gap: 12 }}>
          <span style={{ fontFamily: DISPLAY, fontSize: 15, letterSpacing: '0.04em', color: C.ink }}>LA TIRA</span>
          <div className="flex-1 kx-band" aria-hidden style={{ height: 2, opacity: 0.5 }} />
          <span style={{ fontFamily: MONO, fontSize: 10, letterSpacing: '0.1em', color: C.muted }}>{st.total} FOTOGRAMAS</span>
        </div>

        <div style={{ background: C.card, borderRadius: 8, padding: '9px 0', boxShadow: C.shadow }}>
          <Sprockets />
          <div className="grid grid-cols-3" style={{ gap: 6, padding: '10px 8px' }}>
            {album.index.map((entry, i) => {
              // La casilla se conforma con la miniatura; la foto grande es el
              // respaldo para lo subido antes de que existieran.
              const url = thumbs[entry.id] || photos[entry.id];
              const f = filmById(entry.film);
              return (
                <button type="button" key={entry.id} onClick={() => url && setLightbox(entry.id)}
                  className="relative" disabled={!url}
                  aria-label={url ? `Abrir el fotograma ${i + 1} de ${entry.name}` : `Fotograma ${i + 1}`}
                  style={{
                    aspectRatio: '4 / 3', background: url ? '#000' : C.bg,
                    border: `1px solid ${C.line}`,
                    borderRadius: 2, overflow: 'hidden', cursor: url ? 'pointer' : 'default',
                  }}>
                  {url ? (
                    // La tira puede tener treinta casillas y en pantalla caben
                    // seis: las de más abajo no se descargan hasta que se llega.
                    <img src={url} alt="" loading="lazy" decoding="async"
                      // Lo que se pintó fue la miniatura si la había: es esa
                      // firma, y no la de la foto grande, la que hay que renovar.
                      onError={() => onBrokenPhoto(entry, Boolean(thumbs[entry.id]))}
                      className="w-full h-full" style={{ objectFit: 'cover' }} />
                  ) : (
                    <div className="absolute inset-0 flex items-center justify-center">
                      {st.revealed && !st.canSeePhotos
                        ? <Lock size={13} style={{ color: C.line }} />
                        : st.canSeePhotos
                          ? <Loader2 size={14} className="animate-spin" style={{ color: C.line }} />
                          : <span style={{ fontFamily: MONO, fontSize: 9, color: C.line, letterSpacing: '0.06em' }}>
                              {entry.name.slice(0, 8).toUpperCase()}
                            </span>}
                    </div>
                  )}
                  <span className="absolute" style={{ top: 3, left: 4, fontFamily: MONO, fontSize: 8, color: C.amber }}>
                    {pad(i + 1)}
                  </span>
                  {!url && (
                    <span className="absolute" style={{ bottom: 4, right: 4, width: 8, height: 8, borderRadius: 2, background: f.gradient }} />
                  )}
                </button>
              );
            })}

            {/* Las que aún están en el dispositivo. Se ven desde el primer
                momento: quien dispara sin cobertura tiene que poder comprobar
                que su foto existe. */}
            {pending.map((item) => (
              <div key={item.clientCaptureId} className="relative"
                style={{
                  aspectRatio: '4 / 3', background: '#000',
                  border: `1px solid ${C.amber}`, borderRadius: 2, overflow: 'hidden',
                }}>
                {localUrls[item.clientCaptureId] && (
                  <img src={localUrls[item.clientCaptureId]} alt="" decoding="async"
                    className="w-full h-full" style={{ objectFit: 'cover', opacity: 0.55 }} />
                )}
                <span className="absolute inset-x-0 bottom-0 text-center" style={{
                  fontFamily: MONO, fontSize: 8, letterSpacing: '0.1em', color: C.amber,
                  background: 'rgba(19,16,16,0.72)', padding: '3px 0',
                }}>EN COLA</span>
              </div>
            ))}

            {Array.from({ length: huecos }).map((_, i) => (
              <div key={`hueco-${i}`} className="relative"
                style={{ aspectRatio: '4 / 3', background: C.bg, border: `1px solid ${C.lineSoft}`, borderRadius: 2 }}>
                <span className="absolute" style={{ top: 3, left: 4, fontFamily: MONO, fontSize: 8, color: C.amberGhost }}>
                  {pad(album.index.length + pending.length + i + 1)}
                </span>
              </div>
            ))}
          </div>
          <Sprockets />
        </div>

        {restantes > 0 && (
          <Btn variant="ghost" onClick={loadMore} disabled={loadingMore} className="w-full mt-3">
            {loadingMore ? 'Sacando del líquido…' : `Ver ${restantes} fotogramas más`}
          </Btn>
        )}
      </div>

      {lightbox && (
        <ErrorBoundary scope="lightbox" onBack={() => setLightbox(null)} backLabel="Cerrar">
          <Lightbox album={album} photos={photos} thumbs={thumbs} startId={lightbox}
            onNeedPhotos={needPhotos} onBrokenPhoto={onBrokenPhoto}
            onClose={() => setLightbox(null)} notify={notify} />
        </ErrorBoundary>
      )}
    </div>
  );
}
