'use client';

/* ==================================================================== *
 *  REELUS — la aplicación (web, PWA)
 *
 *  Este archivo es el ARMAZÓN: quién ha entrado, qué pantalla se ve y el
 *  estado compartido de los carretes. Lo demás vive en `src/features/`, por
 *  responsabilidad y no por tamaño:
 *
 *    features/camera/      el visor, el revelado y la codificación
 *    features/photos/      la cola offline, su vaciado y la mesa de luz
 *    features/albums/      la pantalla del carrete y las reglas de estado
 *    features/realtime/    la escucha y cómo se aplica cada aviso
 *    features/films/       las películas y dónde se eligen
 *    features/ui/          paleta, primitivas y red de errores
 *
 *  Las dos pantallas pesadas —cámara y mesa de luz— se cargan bajo demanda:
 *  quien entra a mirar sus carretes no descarga la lógica de cámara.
 * ==================================================================== */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import dynamic from 'next/dynamic';
import {
  Camera, Plus, Users, X, Loader2, AlertTriangle, Upload,
  MailCheck, LogOut, Settings, SwitchCamera, KeyRound, UserRound,
  Trash2, Sun, Moon, SunMoon, Images, FolderOpen, HardDrive,
} from 'lucide-react';
import NextImage from 'next/image';

import {
  ALBUM_PAGE, createAlbum as createRemoteAlbum, deleteAlbum as deleteRemoteAlbum, forgetAlbum as forgetRemoteAlbum,
  getAlbumById, getAlbumPhotos, joinAlbum as joinRemoteAlbum, listAlbums, loadProfile, coverUrl,
  memberName, purgeDeletedAlbums, revealAlbum, saveProfile, updateAlbum as updateRemoteAlbum,
} from '@/services/supabase/repository';
import { mergeAlbums, mergeStrip, sortStrip } from '@/services/supabase/mappers';
import { login, logout, onAuthChange, register, requestPasswordReset, resendConfirmation, updatePassword, verifyPassword, type Account } from '@/services/supabase/auth';
import { subscribeToAlbum, type AlbumEvent } from '@/features/realtime/subscribe';
import { applyAlbumEvents, withMemberName } from '@/features/realtime/apply-event';
import { albumStatus } from '@/features/albums/album-status';
import { allPending, dropAlbum, enqueue, type PendingPhoto } from '@/features/photos/photo-queue';
import { canvasToBlob } from '@/services/images/encode';
import { olvidarTodasLasFotos } from '@/services/cache/photo-cache';
import GalleryView from '@/features/local/GalleryView';
import ImportPhotoView from '@/features/local/ImportPhotoView';
import PhotoDetail from '@/features/local/PhotoDetail';
import LocalAlbumView from '@/features/local/LocalAlbumView';
import PhotoPicker from '@/features/local/PhotoPicker';
import { addPhotosToAlbum, clearLocal, createAlbum as createLocalAlbum, listAlbums as listLocalAlbums, savePhoto as saveLocalPhotoToDb, type LocalAlbumSummary } from '@/features/local/local-library';
import { ChoiceSheet, ConfirmSheet, LocalImage, PromptSheet, useLocalData } from '@/features/local/ui';
import { describeUpload, pendingFromLocal, type SharedTarget, type UploadSummary } from '@/features/local/shared-upload';
import { readGuest, readKeepOriginals, saveGuest, saveKeepOriginals } from '@/features/local/prefs';
import { queueState, refreshQueueCount, subscribeQueue, syncPending, uploadWithoutQueue, watchConnection, type SyncOutcome } from '@/features/photos/photo-sync';
import { encodeCanvas, decodeImageFile, releaseImage, type EncodedImage } from '@/services/images/encode';
import { makeCover, makeThumb } from '@/features/camera/image-processor';
import { filmById } from '@/features/films/films';
import { FilmGrid, DateStampGrid, Muestrario } from '@/features/films/pickers';
import { C, DISPLAY, MONO, THEMES, readTheme, saveTheme } from '@/features/ui/theme';
import {
  Avatar, Aviso, Badge, Barra, Btn, Card, Countdown, Field, Header, PasswordField, Rotulo, Sprockets, Toggle,
  fmtDate, inputStyle, listNames, pad, toLocalInput,
} from '@/features/ui/primitives';
import ErrorBoundary from '@/features/ui/ErrorBoundary';
import ConnectionBadge from '@/features/ui/ConnectionBadge';
import { useSystemBack } from '@/features/ui/use-system-back';
import AlbumView from '@/features/albums/AlbumView';
import { AjusteAvisos } from '@/features/push/AvisosPush';
import { refrescarSuscripcion } from '@/features/push/subscribe';
import type { CaptureExtra, CaptureOutcome } from '@/features/camera/CameraView';
import { logEvent } from '@/services/observability/log';
import logoImage from '@/media/logo.png';
import type { Album, AlbumSettings, Identity, PhotoEntry } from '@/types/domain';

/* La cámara es, con diferencia, la pantalla más pesada: getUserMedia, el motor
 * de revelado, el grano píxel a píxel y la codificación. Quien entra a mirar
 * sus carretes no tiene por qué descargar nada de eso. */
const CameraView = dynamic(() => import('@/features/camera/CameraView'), {
  ssr: false,
  loading: () => (
    <div className="flex items-center justify-center" style={{ minHeight: 320 }}>
      <Loader2 size={22} className="animate-spin" style={{ color: C.yellowInk }} />
    </div>
  ),
});

/* Cuánto se considera fresca la lista de inicio.
 *
 * Volver a inicio no cambia nada de la lista: los carretes que se han tocado ya
 * se han corregido en memoria y el que está abierto lo mantiene al día
 * Realtime. Antes se volvía a pedir entera cada vez que se salía de un carrete,
 * y el ir y venir entre inicio y carrete era, él solo, una consulta por viaje. */
const LIST_FRESH = 5 * 60_000;

type View = 'home' | 'settings' | 'create' | 'join' | 'album' | 'edit' | 'camera'
  /* Lo local, como las pestañas Cámara y Galería de la app y sus álbumes. */
  | 'free-camera' | 'gallery' | 'import-photo' | 'photo' | 'local-album' | 'picker';
/** A dónde van las fotos elegidas en el selector. */
type PickerTarget = { kind: 'local'; albumId: string } | { kind: 'shared'; albumId: string; max: number };
type Notify = (msg: string) => void;
type AlbumFormValues = AlbumSettings & { cover?: Blob | null; coverExt?: 'webp' | 'jpg' };
type CoverPreview = { url: string; blob: Blob | null; ext: 'webp' | 'jpg' | null };
type SimpleBackProps = { onBack: () => void };
type CreditsProps = { onCredits: () => void };
type AuthMode = 'login' | 'register' | 'forgot';

/* ------------------------------ rutas ------------------------------ *
 *  La misma app vive en dos direcciones: /login (acceso; ahí aterrizan los
 *  correos de Supabase, también los que pide la app Android) y /app (dentro).
 *  Al cambiar la sesión solo se corrige la barra de direcciones, sin recargar:
 *  el estado de la app ya es el correcto. Se conservan ?album= y el resto.
 * ------------------------------------------------------------------- */
export const APP_PATH = '/app';
export const LOGIN_PATH = '/login';

function syncRoute(signedIn: boolean) {
  if (typeof window === 'undefined') return;
  const { pathname, search, hash } = window.location;
  const target = signedIn ? APP_PATH : LOGIN_PATH;
  const wrong = signedIn ? pathname.startsWith(LOGIN_PATH) : pathname.startsWith(APP_PATH);
  if (wrong) window.history.replaceState(window.history.state, '', target + search + hash);
}

/* --------------------------------- app ----------------------------- */
export default function CamaraDesechable() {
  const [booted, setBooted] = useState(false);
  const [account, setAccount] = useState<Account | null>(null);
  const [me, setMe] = useState<Identity | null>(null);
  const [nameDraft, setNameDraft] = useState('');
  const [view, setView] = useState<View>('home');
  const [albums, setAlbums] = useState<Album[]>([]);
  const [active, setActive] = useState<Album | null>(null);
  const [busy, setBusy] = useState(false);
  const [credits, setCredits] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  /* Sin cuenta: solo lo local (cámara libre, galería y álbumes), como la app
   * móvil sin sesión. Se lee al arrancar, no en el primer render, para no
   * desentonar con lo que pinta el servidor. */
  const [guest, setGuest] = useState(false);
  /* La navegación de lo local es una pila: a la galería se llega desde inicio,
   * desde la cámara o desde un carrete, y "atrás" vuelve a donde estaba. */
  const [trail, setTrail] = useState<View[]>([]);
  const [photoId, setPhotoId] = useState<string | null>(null);
  const [localAlbumId, setLocalAlbumId] = useState<string | null>(null);
  const [picker, setPicker] = useState<PickerTarget | null>(null);

  /* El temporizador del aviso anterior se cancela al poner uno nuevo.
   *
   * Sin esto, cada `notify` programaba su propio borrado sin tocar el que ya
   * estaba en marcha: un segundo aviso a los tres segundos del primero se lo
   * encontraba a los doscientos milisegundos y desaparecía sin que nadie lo
   * hubiera leído. Se nota con dos errores seguidos, que es lo normal en el
   * formulario de acceso. */
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const notify = useCallback((msg: string) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast(msg);
    toastTimer.current = setTimeout(() => { toastTimer.current = null; setToast(null); }, 3200);
  }, []);
  useEffect(() => () => { if (toastTimer.current) clearTimeout(toastTimer.current); }, []);

  /* ------------------------ la cola de disparos --------------------- */
  const [queue, setQueue] = useState(() => queueState());
  const [pendingItems, setPendingItems] = useState<PendingPhoto[]>([]);

  const refreshQueue = useCallback(async () => {
    if (!me) {
      setPendingItems([]);
      await refreshQueueCount();
      return [];
    }
    const items = await allPending(me.uid);
    setPendingItems(items);
    await refreshQueueCount(me.uid);
    return items;
  }, [me]);

  /* El carrete abierto, accesible desde los callbacks sin volver a suscribirse
   * cada vez que cambia. */
  const activeRef = useRef<Album | null>(null);
  useEffect(() => { activeRef.current = active; }, [active]);

  /* Cuándo se trajo la lista por última vez, para no volver a pedirla por
   * volver a inicio. Tras crear, unirse, editar, revelar o eliminar sí se pide
   * siempre: ahí la lista ha cambiado de verdad. */
  const listLoadedAt = useRef(0);

  /* La lista va por páginas: `albumsComplete` dice si ya se llegó al final, que
   * es lo que decide si se pinta el "ver más". */
  const [albumsComplete, setAlbumsComplete] = useState(false);
  const [loadingMoreAlbums, setLoadingMoreAlbums] = useState(false);

  /* Cuántos carretes hay cargados ahora mismo. En una referencia y no en las
   * dependencias de los callbacks: si `loadAlbums` se rehiciera con cada cambio
   * de la lista, el efecto que la carga volvería a dispararse solo. */
  const albumsCountRef = useRef(0);
  useEffect(() => { albumsCountRef.current = albums.length; }, [albums.length]);

  /** Trae la primera página y avisa si falla. `null` cuando no hay nada que pintar. */
  const fetchAlbums = useCallback(async (limit = ALBUM_PAGE): Promise<Album[] | null> => {
    try {
      const list = await listAlbums(0, limit);
      listLoadedAt.current = Date.now();
      // Una página incompleta significa que ya no hay más detrás.
      setAlbumsComplete(list.length < limit);
      return list;
    } catch (error) {
      notify(error instanceof Error ? error.message : 'No se pudieron cargar los carretes.');
      return null;
    }
  }, [notify]);

  const loadAlbums = useCallback(async ({ maxAge = 0 }: { maxAge?: number } = {}) => {
    if (maxAge && Date.now() - listLoadedAt.current < maxAge) return;
    /* Se recupera TANTO COMO hubiera cargado, no solo la primera página: quien
     * había pedido tres páginas y entra a un carrete no debería encontrarse
     * veinte al volver. El tope de 200 es el mismo que aplica la función en
     * Postgres, así que pedir más no traería nada. */
    const list = await fetchAlbums(Math.min(200, Math.max(ALBUM_PAGE, albumsCountRef.current)));
    if (list) setAlbums(list);
  }, [fetchAlbums]);

  /** La siguiente página de la lista. Se pide solo si alguien la reclama. */
  const loadMoreAlbums = useCallback(async () => {
    if (loadingMoreAlbums || albumsComplete) return;
    setLoadingMoreAlbums(true);
    try {
      const page = await listAlbums(albumsCountRef.current);
      // `mergeAlbums` descarta repetidos: la lista va por fecha descendente y un
      // carrete creado entre dos páginas desplaza todo lo demás hacia abajo.
      setAlbums((current) => mergeAlbums(current, page));
      setAlbumsComplete(page.length < ALBUM_PAGE);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'No se pudieron cargar más carretes.');
    } finally { setLoadingMoreAlbums(false); }
  }, [loadingMoreAlbums, albumsComplete, notify]);

  /* Recibe el id en vez de leerlo del estado: así no depende de nada y no se
   * rehace en cada cambio del carrete. Se reserva para lo excepcional —un aviso
   * que no se sabe aplicar—: lo normal es corregir el carrete en memoria. */
  const refreshActive = useCallback(async (albumId: string | null | undefined) => {
    if (!albumId) return;
    try {
      const updated = await getAlbumById(albumId);
      // Solo se pisa el carrete abierto si sigue siendo el mismo: entre la
      // petición y la respuesta puede haberse salido a otro.
      setActive((current) => current && current.id === updated.id ? updated : current);
      setAlbums((current) => current.map((album) => album.id === updated.id ? { ...updated, index: [] } : album));
    } catch { /* puede haberse eliminado o haber cambiado el acceso */ }
  }, []);

  // Una sola suscripción cubre el arranque, el login, el logout y la vuelta
  // desde el enlace de confirmación del correo.
  useEffect(() => {
    let alive = true;
    let arrancado = false;

    async function apply(next: Account | null, recovery: boolean) {
      if (!alive) return;
      setAccount(next);
      syncRoute(next !== null);
      // Solo se enciende con el evento de recuperación y se apaga al elegir
      // contraseña o al salir: los eventos que llegan después (SIGNED_IN,
      // USER_UPDATED) no deben tumbar la pantalla antes de tiempo.
      if (recovery) setRecovering(true);
      if (!next) {
        setMe(null);
        setAlbums([]);
        setActive(null);
        setView('home');
        setTrail([]);
        setRecovering(false);
        setGuest(readGuest());
        // La cola queda asociada a su user_id en IndexedDB: no se enseña ni se
        // procesa con otra cuenta, pero al volver a entrar se recupera.
        setPendingItems([]);
        void refreshQueueCount();
      } else {
        // Con cuenta ya no hace falta el modo sin cuenta; lo local sigue ahí.
        if (readGuest()) { saveGuest(false); setGuest(false); }
        try {
          const profile = await loadProfile();
          if (alive) setMe(profile);
        } catch (error) { notify(error instanceof Error ? error.message : 'No se pudo cargar tu perfil.'); }
      }
      if (!alive) return;
      arrancado = true;
      setBooted(true);
    }

    const stop = onAuthChange((next, recovery) => void apply(next, recovery));

    // Red de seguridad: si hay sesión guardada, auth-js la renueva contra el
    // servidor antes de emitir nada, y si el servidor no responde reintenta con
    // espera creciente. Sin esto la app se queda cargando para siempre —que es
    // justo lo que pasa con el proyecto de Supabase caído o pausado.
    const watchdog = setTimeout(() => {
      if (!alive || arrancado) return;
      notify('El servidor no responde. Comprueba tu conexión y que el proyecto de Supabase siga activo.');
      setBooted(true);
    }, 8000);

    return () => { alive = false; clearTimeout(watchdog); stop(); };
  }, [notify]);

  /* La primera carga va con su propio cancelador: si se cierra la sesión
   * mientras la lista viene de camino, la respuesta ya no pinta nada. */
  useEffect(() => {
    if (!me) return undefined;
    let alive = true;
    /* La regla avisa de estados puestos en el propio efecto, que encadenan
     * renders. Aquí no: el callback de un `then` corre en un microtask, nunca
     * durante el efecto. El analizador no distingue esa frontera, y la alternativa
     * —no cargar la lista al entrar— no existe. */
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchAlbums().then((list) => { if (alive && list) setAlbums(list); });
    /* De paso se limpian las lápidas de los carretes eliminados hace más de un
     * mes: el aviso ya ha cumplido y la fila deja de ocupar sitio. Una vez por
     * sesión y sin esperar el resultado; si falla, la próxima. */
    void purgeDeletedAlbums();
    return () => { alive = false; };
  }, [me, fetchAlbums]);

  /**
   * Mete una foto ya subida en el carrete que hay en memoria.
   *
   * Con la tira paginada, la foto solo entra en `index` si la tira estaba
   * ENTERA: colarla en el hueco 41 de un carrete de trescientas le pondría un
   * número de fotograma que no le corresponde. Los contadores suben siempre,
   * que es lo que pinta la pantalla.
   */
  const appendPhoto = useCallback((albumId: string, entry: PhotoEntry) => {
    const add = (album: Album | null): Album | null => {
      if (!album || album.id !== albumId) return album;
      if (album.index.some((p) => p.id === entry.id || p.captureId === entry.captureId)) return album;
      const completo = album.index.length >= (album.total ?? 0);
      return {
        ...album,
        index: completo ? sortStrip([...album.index, entry]) : album.index,
        counts: album.counts ? { ...album.counts, [entry.uid]: (album.counts[entry.uid] || 0) + 1 } : null,
        total: (album.total ?? 0) + 1,
      };
    };
    setActive((current) => add(current));
    setAlbums((current) => current.map((album) => add(album) ?? album));
  }, []);

  /** Aplica lo que ha salido de vaciar la cola: fotos dentro, rechazos avisados. */
  const applyOutcome = useCallback((outcome: SyncOutcome) => {
    for (const { albumId, photo } of outcome.uploaded) appendPhoto(albumId, photo);
    if (outcome.uploaded.length) {
      notify(outcome.uploaded.length === 1
        ? 'Foto pendiente subida al carrete.'
        : `${outcome.uploaded.length} fotos pendientes subidas al carrete.`);
    }
    for (const rechazo of outcome.rejected) {
      notify(rechazo.closed
        ? 'Una foto no ha entrado: el carrete ya estaba cerrado.'
        : 'Una foto no ha entrado en el carrete.');
      void refreshActive(rechazo.albumId);
    }
    void refreshQueue();
  }, [appendPhoto, notify, refreshActive, refreshQueue]);

  /* Los cuatro momentos en los que puede haber algo que subir: al abrir, al
   * volver la conexión, al volver a la pestaña y cuando el Service Worker
   * despierta con Background Sync. */
  useEffect(() => {
    if (!me) return undefined;
    const unsubscribe = subscribeQueue(setQueue);
    const stop = watchConnection(me.uid, applyOutcome);
    /* Misma frontera que la carga inicial de la lista: `refreshQueue` es
     * asíncrona y sus setState corren en un microtask, nunca durante el efecto.
     * El analizador no distingue esa frontera. */
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refreshQueue();

    const onSwMessage = (event: MessageEvent) => {
      if (event.data?.tipo === 'vaciar-cola') void syncPending(me.uid).then(applyOutcome);
    };
    navigator.serviceWorker?.addEventListener('message', onSwMessage);

    return () => {
      unsubscribe();
      stop();
      navigator.serviceWorker?.removeEventListener('message', onSwMessage);
    };
  }, [me, applyOutcome, refreshQueue]);

  /**
   * Un aviso de Realtime se aplica sobre el carrete que ya está en memoria.
   *
   * Antes, CUALQUIER aviso que no fuese una foto nueva volvía a bajar la ficha
   * completa del carrete. En uno de diez personas, cada foto que subía
   * cualquiera hacía que los otros nueve dispositivos se descargasen las
   * trescientas filas otra vez. Ahora el aviso trae la fila entera y se aplica
   * tal cual; lo único que sale a la red es el NOMBRE de quien acaba de entrar
   * —una fila— y la firma de una portada nueva.
   */
  const onRemoteEvents = useCallback((events: AlbumEvent[]) => {
    const album = activeRef.current;
    if (!album) return;

    const { album: next, changed, unknownMembers, reload } = applyAlbumEvents(album, events);
    if (reload) { void refreshActive(album.id); return; }
    if (!changed) return;

    const put = (updated: Album) => {
      setActive((current) => (current && current.id === updated.id ? updated : current));
      setAlbums((current) => current.map((a) => (a.id === updated.id
        // La lista de inicio no guarda la tira: solo se le pasan los contadores.
        ? { ...updated, index: a.index } : a)));
    };
    put(next);

    for (const uid of unknownMembers) {
      void memberName(uid).then((name) => {
        setActive((current) => (current && current.id === next.id ? withMemberName(current, uid, name) : current));
        setAlbums((current) => current.map((a) => (a.id === next.id ? withMemberName(a, uid, name) : a)));
      });
    }

    // La portada ha cambiado: hay que firmar la nueva antes de poder pintarla.
    if (next.coverPath && !next.cover) {
      void coverUrl(next.coverPath).then((url) => {
        if (!url) return;
        setActive((current) => (current && current.id === next.id ? { ...current, cover: url } : current));
        setAlbums((current) => current.map((a) => (a.id === next.id ? { ...a, cover: url } : a)));
      });
    }
  }, [refreshActive]);

  useEffect(() => active?.id ? subscribeToAlbum(active.id, onRemoteEvents) : undefined, [active?.id, onRemoteEvents]);

  /** La siguiente página de la tira. Se pide solo si alguien llega al final. */
  const loadMorePhotos = useCallback(async () => {
    const album = activeRef.current;
    if (!album) return;
    try {
      const names = new Map(album.members.map((m) => [m.uid, m.name]));
      const page = await getAlbumPhotos(album.id, album.index.length, names);
      if (!page.length) return;
      setActive((current) => {
        if (!current || current.id !== album.id) return current;
        return { ...current, index: mergeStrip(current.index, page) };
      });
    } catch (error) {
      notify(error instanceof Error ? error.message : 'No se pudieron cargar más fotogramas.');
    }
  }, [notify]);

  async function saveIdentity() {
    const name = nameDraft.trim();
    if (!name) return;
    try { setMe(await saveProfile(name)); }
    catch (error) { notify(error instanceof Error ? error.message : 'No se pudo guardar tu nombre.'); }
  }

  /* Desde ajustes: el error sube para que el formulario lo enseñe donde toca.
   * Al renombrarse cambia el nombre que va con las fotos, así que se corrige en
   * los carretes que ya están en memoria. Volver a bajar la lista entera por un
   * nombre propio que ya conocemos no aportaba nada. */
  async function renameIdentity(name: string) {
    const perfil = await saveProfile(name);
    setMe(perfil);
    const rename = (album: Album): Album => ({
      ...album,
      ownerName: album.ownerUid === perfil.uid ? perfil.name : album.ownerName,
      members: album.members.map((m) => m.uid === perfil.uid ? { ...m, name: perfil.name } : m),
      index: album.index.map((p) => p.uid === perfil.uid ? { ...p, name: perfil.name } : p),
    });
    setAlbums((current) => current.map(rename));
    setActive((current) => current ? rename(current) : current);
  }

  async function signOut() {
    if (pendingItems.length > 0) notify('Tus fotos pendientes quedan guardadas para esta cuenta y se retomarán al volver a entrar.');
    // onAuthChange se encarga de vaciar el estado y volver al acceso.
    try { await logout(); }
    catch (error) { notify(error instanceof Error ? error.message : 'No se pudo cerrar la sesión.'); }
  }

  /* Mete o reemplaza un carrete en la lista sin volver a pedirla.
   *
   * Crear, unirse, editar y revelar ya devuelven la ficha entera del carrete
   * afectado: bajar además la lista completa era pedir por segunda vez lo que
   * ya se tenía, y de paso los datos de todos los demás carretes. */
  const rememberAlbum = useCallback((album: Album) => {
    setAlbums((current) => {
      const known = current.some((a) => a.id === album.id);
      // La lista va por fecha de creación descendente: uno nuevo entra arriba.
      return known ? current.map((a) => a.id === album.id ? album : a) : [album, ...current];
    });
  }, []);

  async function createAlbum(input: AlbumFormValues) {
    setBusy(true);
    try {
      const album = await createRemoteAlbum(input);
      rememberAlbum(album);
      setActive(album);
      setView('album');
    } catch (error) { notify(error instanceof Error ? error.message : 'No se pudo crear el carrete.'); }
    finally { setBusy(false); }
  }

  async function joinAlbum(rawCode: string) {
    const code = rawCode.trim().toUpperCase();
    if (code.length !== 6) { notify('El código tiene 6 caracteres.'); return; }
    setBusy(true);
    try {
      const album = await joinRemoteAlbum(code);
      rememberAlbum(album);
      setActive(album);
      setView('album');
    } catch (error) { notify(error instanceof Error ? error.message : `No existe ningún carrete con el código ${code}.`); }
    finally { setBusy(false); }
  }

  /* En `useCallback` y no suelta porque el efecto de aquí abajo la necesita
   * estable: con una función nueva en cada render, el efecto se desmontaría y
   * volvería a montarse sesenta veces por minuto. */
  const openAlbum = useCallback(async (id: string) => {
    setBusy(true);
    try { setActive(await getAlbumById(id)); setView('album'); }
    catch (error) { notify(error instanceof Error ? error.message : 'Ese carrete no está disponible.'); }
    finally { setBusy(false); }
  }, [notify]);

  /* ------------------- la vuelta desde el aviso de revelado ------------- *
   *  Dos caminos hasta el mismo sitio:
   *
   *    · LA APP ESTABA CERRADA. El Service Worker abre una ventana en
   *      `/?album=<uuid>` y el carrete sale del parámetro.
   *    · LA APP YA ESTABA ABIERTA. Ahí cambiar la URL no serviría —la app
   *      navega con estado de React, no con rutas— y recargar tiraría la cola
   *      de fotos pendientes, así que el Service Worker le pasa el id por
   *      mensaje y esto lo recoge.
   *
   *  Va después del arranque (`me`) a propósito: sin perfil cargado no hay
   *  sesión con la que pedir la ficha del carrete.
   * --------------------------------------------------------------------- */
  const uid = me?.uid;
  useEffect(() => {
    if (!uid) return undefined;

    const desdeUrl = new URLSearchParams(window.location.search).get('album');
    if (desdeUrl) {
      /* La URL se limpia ANTES de abrir nada: si se quedara puesta, recargar la
       * página —o el gesto de atrás del sistema— volvería a saltar al mismo
       * carrete una y otra vez. */
      window.history.replaceState(null, '', window.location.pathname);
      /* Aquí el aviso de la regla es literal y no como en los otros dos casos
       * del archivo: `openAlbum` pone `busy` ANTES de su primer `await`, o sea
       * durante el efecto. Es un render de más, una sola vez, y solo cuando se
       * llega desde una notificación; el precio de evitarlo sería abrir el
       * carrete un tic más tarde de lo que se abre la app. */
      // eslint-disable-next-line react-hooks/set-state-in-effect
      void openAlbum(desdeUrl);
    }

    const onAviso = (event: MessageEvent) => {
      if (event.data?.tipo === 'abrir-carrete' && typeof event.data.albumId === 'string') {
        void openAlbum(event.data.albumId);
      }
    };
    navigator.serviceWorker?.addEventListener('message', onAviso);

    /* Y de paso se vuelve a guardar la suscripción de este dispositivo tal y
     * como está ahora. El navegador puede haberla rotado por su cuenta, y desde
     * el Service Worker no hay sesión con la que escribirla en la base. */
    void refrescarSuscripcion();

    return () => navigator.serviceWorker?.removeEventListener('message', onAviso);
  }, [uid, openAlbum]);

  /**
   * UN DISPARO NO SE PIERDE.
   *
   * El orden importa y es el corazón de todo: primero los bytes se guardan en
   * el dispositivo con su identificador de captura, y SOLO DESPUÉS se intenta
   * subir. Si no hay cobertura, si Supabase no responde o si la app se cierra a
   * media subida, la foto sigue ahí y se reintenta sola al volver.
   *
   * Devuelve qué ha pasado para que el visor lo diga con precisión: no es lo
   * mismo "guardada, se subirá luego" que "no se ha podido guardar".
   */
  async function savePhoto(canvas: HTMLCanvasElement, filmId: string, capturedAt: number): Promise<CaptureOutcome> {
    const album = activeRef.current;
    if (!album || !me) return 'perdida';

    let encoded: EncodedImage | null;
    let thumb: EncodedImage | null;
    try {
      encoded = await encodeCanvas(canvas);
      // La miniatura sale del canvas ya revelado: es la misma foto reducida, no
      // un segundo revelado que pudiera salir distinto.
      thumb = encoded ? await makeThumb(canvas) : null;
    } catch {
      logEvent('photo_processing_failed', { paso: 'codificar' });
      return 'perdida';
    }
    if (!encoded) { logEvent('photo_processing_failed', { paso: 'codificar' }); return 'perdida'; }

    const item: PendingPhoto = {
      clientCaptureId: crypto.randomUUID(),
      albumId: album.id,
      userId: me.uid,
      capturedAt,
      film: filmId,
      ext: encoded.ext,
      mime: encoded.mime,
      blob: encoded.blob,
      thumbBlob: thumb?.blob ?? null,
      status: 'pending',
      retryCount: 0,
      createdAt: Date.now(),
      nextAttemptAt: 0,
      lastError: null,
    };

    const guardada = await enqueue(item);
    if (!guardada) logEvent('photo_queue_unavailable', { albumId: album.id });
    await refreshQueue();

    /* Sin IndexedDB no hay cola de la que tirar, así que la foto se sube a
     * pelo: es su única oportunidad. Si falla, hay que decir la verdad —esa
     * fotografía se ha perdido—, que es justo lo que la cola evita. */
    const outcome = guardada ? await syncPending(me.uid) : await uploadWithoutQueue(item);
    const subida = outcome.uploaded.find((u) => u.photo.captureId === item.clientCaptureId);
    const rechazo = outcome.rejected.length ? outcome.rejected[0] : null;

    // Las demás fotos que hayan salido en el mismo vaciado también entran.
    for (const { albumId, photo } of outcome.uploaded) {
      if (photo.captureId !== item.clientCaptureId) appendPhoto(albumId, photo);
    }
    if (subida) appendPhoto(subida.albumId, subida.photo);
    /* Se espera a que la cola quede al día ANTES de volver: si no, durante un
     * instante la tira enseñaría la foto dos veces —la subida y la que todavía
     * figura como pendiente—. */
    await refreshQueue();

    if (subida) return 'subida';
    if (rechazo?.closed) { void refreshActive(album.id); return 'cerrado'; }
    if (rechazo) { void refreshActive(album.id); return 'perdida'; }
    return guardada ? 'en-cola' : 'perdida';
  }

  async function updateAlbum(patch: AlbumSettings, cover?: Blob | null, coverExt?: 'webp' | 'jpg') {
    if (!active?.id) return;
    try {
      const updated = await updateRemoteAlbum(active.id, patch, cover, coverExt);
      setActive(updated);
      rememberAlbum({ ...updated, index: [] });
    } catch (error) { notify(error instanceof Error ? error.message : 'No se pudo actualizar el carrete.'); }
  }

  /* Eliminar se lleva los archivos del bucket y las fotos de la base; la ficha
   * queda marcada un tiempo para que quien estaba dentro se encuentre el aviso
   * en vez de un hueco sin explicación, y se borra del todo cuando la última
   * persona la quita de su lista o cuando pasa el plazo. */
  async function deleteAlbum() {
    if (!active) return;
    setBusy(true);
    try {
      const id = active.id;
      const perdidas = active.total ?? active.index.length;
      await deleteRemoteAlbum(active);
      // Lo que quedaba en cola de ese carrete ya no tiene dónde ir.
      await dropAlbum(id, me?.uid);
      await refreshQueue();
      setActive(null);
      setView('home');
      // La lápida ya se conoce: no hace falta volver a preguntar por la lista.
      setAlbums((current) => current.map((a) => a.id === id
        ? { ...a, deletedAt: Date.now(), cover: null, index: [], counts: {}, total: perdidas }
        : a));
      notify('Carrete eliminado. Quien estaba dentro verá el aviso.');
    } catch (error) { notify(error instanceof Error ? error.message : 'No se pudo eliminar el carrete.'); }
    finally { setBusy(false); }
  }

  async function forgetAlbum(id: string) {
    setBusy(true);
    try {
      await forgetRemoteAlbum(id);
      await dropAlbum(id, me?.uid);
      await refreshQueue();
      setActive(null);
      setView('home');
      setAlbums((current) => current.filter((a) => a.id !== id));
      notify('Carrete quitado de tu lista.');
    } catch (error) { notify(error instanceof Error ? error.message : 'No se pudo quitar el carrete.'); }
    finally { setBusy(false); }
  }

  async function revealNow() {
    if (!active?.id) return;
    try {
      const updated = await revealAlbum(active.id);
      setActive(updated);
      rememberAlbum({ ...updated, index: [] });
      notify('Carrete revelado y cerrado.');
    } catch (error) { notify(error instanceof Error ? error.message : 'No se pudo revelar el carrete.'); }
  }

  const volverAInicio = () => { setActive(null); setView('home'); setTrail([]); void loadAlbums({ maxAge: LIST_FRESH }); };

  /* ------------------------------- lo local ---------------------------- */

  /** Entra en una pantalla local recordando de dónde se venía. */
  function goLocal(next: View) {
    setTrail((t) => [...t, view]);
    setView(next);
  }

  /** Vuelve a la pantalla anterior; sin pila, a inicio (o al carrete abierto). */
  function backLocal() {
    const prev = trail[trail.length - 1] ?? (activeRef.current ? 'album' : 'home');
    setTrail(trail.slice(0, -1));
    setView(prev);
  }

  const openPhoto = (id: string) => { setPhotoId(id); goLocal('photo'); };
  const openLocalAlbum = (id: string) => { setLocalAlbumId(id); goLocal('local-album'); };

  function enterGuest() { saveGuest(true); setGuest(true); setView('home'); setTrail([]); }
  function leaveGuest() { saveGuest(false); setGuest(false); setView('home'); setTrail([]); }

  /** Un disparo de la cámara libre: se revela, se codifica y va a la galería del dispositivo. */
  async function saveFreePhoto(canvas: HTMLCanvasElement, filmId: string, capturedAt: number, extra: CaptureExtra): Promise<CaptureOutcome> {
    try {
      const encoded = await encodeCanvas(canvas);
      if (!encoded) { logEvent('photo_processing_failed', { paso: 'codificar' }); return 'perdida'; }
      const thumb = await makeThumb(canvas);
      let original: Blob | null = null;
      if (extra.original instanceof HTMLCanvasElement) original = await canvasToBlob(extra.original, 'image/jpeg', 0.92);
      else if (extra.original) original = extra.original;
      await saveLocalPhotoToDb({
        blob: encoded.blob, thumb: thumb?.blob ?? null, original, ext: encoded.ext, mime: encoded.mime,
        width: canvas.width, height: canvas.height, createdAt: capturedAt,
        filmId, lensId: extra.recipe.lensId, styleId: extra.recipe.styleId, intensity: extra.recipe.intensity,
      });
      return 'subida';
    } catch (error) {
      logEvent('photo_processing_failed', { paso: 'galeria-local' });
      notify(error instanceof Error ? error.message : 'No se pudo guardar la foto en el dispositivo.');
      return 'perdida';
    }
  }

  /**
   * Fotos de la galería a un carrete compartido, por la misma cola que un
   * disparo: se guardan, se intentan subir y lo que no sale se queda en cola.
   */
  async function uploadLocal(albumId: string, ids: string[]): Promise<UploadSummary> {
    const summary: UploadSummary = { subidas: 0, enCola: 0, fallidas: 0, motivo: null };
    if (!me) return summary;
    const items: PendingPhoto[] = [];
    for (const id of ids) {
      const item = await pendingFromLocal(id, albumId, me.uid);
      if (item) items.push(item);
      else { summary.fallidas++; summary.motivo ??= 'ya no está en el dispositivo'; }
    }
    if (!items.length) return summary;

    const queued: PendingPhoto[] = [];
    const direct: PendingPhoto[] = [];
    for (const item of items) (await enqueue(item) ? queued : direct).push(item);
    await refreshQueue();

    const outcomes: SyncOutcome[] = [];
    if (queued.length) outcomes.push(await syncPending(me.uid));
    for (const item of direct) outcomes.push(await uploadWithoutQueue(item));

    const mias = new Set(items.map((i) => i.clientCaptureId));
    for (const outcome of outcomes) {
      for (const { albumId: a, photo } of outcome.uploaded) {
        appendPhoto(a, photo);
        if (mias.has(photo.captureId)) summary.subidas++;
      }
      for (const rechazo of outcome.rejected) {
        if (rechazo.albumId === albumId) summary.motivo ??= rechazo.closed ? 'el carrete ya está cerrado' : rechazo.reason;
        void refreshActive(rechazo.albumId);
      }
    }
    summary.enCola = (await refreshQueue()).filter((p) => mias.has(p.clientCaptureId)).length;
    summary.fallidas += items.length - summary.subidas - summary.enCola;
    return summary;
  }

  /** Los carretes en los que aún puedes disparar; `null` sin sesión. */
  const sharedTargets: SharedTarget[] | null = me
    ? albums.flatMap((a) => {
        if (a.deletedAt) return [];
        const st = albumStatus(a, me);
        return st.canShoot && st.left > 0 ? [{ id: a.id, name: a.name, code: a.code, left: st.left }] : [];
      })
    : null;

  /** Subir desde la galería al carrete abierto: el selector no deja pasar de lo que te queda. */
  function pickForActive() {
    if (!active || !me) return;
    const st = albumStatus(active, me);
    if (!st.canShoot || st.left <= 0) { notify('En este carrete ya no puedes disparar.'); return; }
    setPicker({ kind: 'shared', albumId: active.id, max: st.left });
    goLocal('picker');
  }

  /* El gesto de "atrás" del móvil retrocede DENTRO de la app en vez de
   * cerrarla. Este retroceso es el mismo que hace la flecha de cada cabecera,
   * escrito una sola vez: si las dos rutas se separan, el gesto empieza a
   * llevar a sitios donde la flecha no lleva. Los créditos y la pantalla de
   * contraseña nueva cuelgan de la raíz y tapan la vista, así que se cierran
   * antes que nada. */
  const enRaiz = view === 'home' && !credits && !recovering;
  useSystemBack(enRaiz, () => {
    if (credits) { setCredits(false); return; }
    if (recovering) { setRecovering(false); return; }
    switch (view) {
      case 'free-camera': case 'gallery': case 'import-photo': case 'photo': case 'local-album': case 'picker': backLocal(); break;
      case 'camera': case 'edit': setView('album'); break;
      case 'album': volverAInicio(); break;
      case 'settings': case 'create': case 'join': setView('home'); break;
      // En 'home' no hay nivel al que bajar: el gesto ya ha salido de la app.
      default: break;
    }
  });

  /* Memorizado y no calculado al vuelo: la pantalla del carrete monta un object
   * URL por cada foto pendiente, y una lista nueva en cada render la haría
   * revocarlos y volver a crearlos sesenta veces por minuto. */
  const activeId = active?.id;
  const pendingHere = React.useMemo(
    () => (activeId ? pendingItems.filter((p) => p.albumId === activeId) : []),
    [pendingItems, activeId],
  );

  if (!booted) return <div className="flex items-center justify-center" style={{ background: C.bg, minHeight: 600 }}><Loader2 size={26} className="animate-spin" style={{ color: C.yellowInk }} /></div>;

  return (
    <div style={{ background: C.bg, minHeight: 600, color: C.ink, fontFamily: 'system-ui, -apple-system, sans-serif' }}>
      <div className="mx-auto" style={{ maxWidth: 520, padding: '24px 18px 40px' }}>
        {me && !credits && <ConnectionBadge state={queue} onRetry={() => void syncPending(me.uid).then(applyOutcome)} />}

        <ErrorBoundary scope="app">
          {/* Los créditos cuelgan de la raíz: se ven con sesión y sin ella. */}
          {credits ? <Creditos onBack={() => setCredits(false)} />
            : !account && !guest ? <AuthGate onCredits={() => setCredits(true)} onGuest={enterGuest} />
            /* La recuperación va antes que el alta de nombre: quien llega desde el
               enlace tiene que poder cambiar la contraseña aunque no tenga perfil. */
            : account && recovering ? <NuevaContrasena email={account.email}
                onDone={() => { setRecovering(false); notify('Contraseña cambiada. Ya puedes usarla para entrar.'); }}
                onSkip={() => setRecovering(false)} />
            : account && !me ? <Onboarding value={nameDraft} onChange={setNameDraft} onSubmit={saveIdentity} onCredits={() => setCredits(true)} />
            /* Lo local: con cuenta y sin ella, igual que en la app. */
            : view === 'free-camera' ? (
              <ErrorBoundary scope="camera" onBack={backLocal} backLabel="Volver">
                <CameraView notify={notify} onBack={backLocal} onCapture={saveFreePhoto}
                  onGallery={() => goLocal('gallery')} />
              </ErrorBoundary>
            )
            : view === 'gallery' ? <GalleryView onBack={backLocal} onOpen={(p) => openPhoto(p.id)} onCamera={() => goLocal('free-camera')} onImport={() => goLocal('import-photo')} />
            : view === 'import-photo' ? <ImportPhotoView onBack={backLocal} onSave={saveFreePhoto} notify={notify} />
            : view === 'photo' && photoId ? (
              <ErrorBoundary scope="photo" onBack={backLocal} backLabel="Volver">
                <PhotoDetail photoId={photoId} onBack={backLocal} notify={notify}
                  sharedTargets={sharedTargets} onUpload={uploadLocal} onSignIn={leaveGuest} />
              </ErrorBoundary>
            )
            : view === 'local-album' && localAlbumId ? (
              <LocalAlbumView albumId={localAlbumId} onBack={backLocal} notify={notify}
                onOpenPhoto={(p) => openPhoto(p.id)}
                onAddPhotos={() => { setPicker({ kind: 'local', albumId: localAlbumId }); goLocal('picker'); }} />
            )
            : view === 'picker' && picker ? (
              picker.kind === 'local' ? (
                <PhotoPicker title="Añadir al álbum" action="Añadir al álbum" notify={notify} onBack={backLocal}
                  onConfirm={async (ids) => {
                    const n = await addPhotosToAlbum(picker.albumId, ids);
                    notify(n === 0 ? 'Esas fotos ya estaban en el álbum.' : n === 1 ? '1 foto añadida.' : `${n} fotos añadidas.`);
                    backLocal();
                  }} />
              ) : (
                <PhotoPicker title="Subir al carrete" action="Subir al carrete" max={picker.max} notify={notify} onBack={backLocal}
                  confirmMessage={(n) => `Se subirán ${n === 1 ? '1 foto revelada' : `${n} fotos reveladas`}, sin ubicación ni metadatos. Cuentan como disparos y la gente del carrete las verá al revelarse.`}
                  onConfirm={async (ids) => {
                    notify(describeUpload(await uploadLocal(picker.albumId, ids)));
                    backLocal();
                  }} />
              )
            )
            : view === 'settings' ? <Ajustes me={me} account={account} notify={notify} onBack={() => setView('home')}
                onRenamed={renameIdentity} onSignOut={signOut} onSignIn={leaveGuest} onCredits={() => setCredits(true)} />
            /* Sin cuenta no hay más que inicio. */
            : !me ? <Home me={null} albums={[]} busy={false} hasMore={false} loadingMore={false} onMore={() => {}}
                onCreate={leaveGuest} onJoin={leaveGuest} onOpen={() => {}} onSettings={() => setView('settings')}
                onCredits={() => setCredits(true)} onCamera={() => goLocal('free-camera')} onGallery={() => goLocal('gallery')}
                onOpenLocal={openLocalAlbum} onSignIn={leaveGuest} notify={notify} />
            : view === 'create' ? <AlbumForm busy={busy} onBack={() => setView('home')} onSubmit={createAlbum} notify={notify} />
            : view === 'join' ? <JoinAlbum busy={busy} onBack={() => setView('home')} onSubmit={joinAlbum} />
            /* El aviso manda sobre cualquier vista del carrete: si lo eliminan
               mientras alguien está dentro, la pantalla cambia sola. */
            : view !== 'home' && active?.deletedAt ? <CarreteEliminado album={active} me={me} busy={busy}
                onBack={volverAInicio} onForget={() => forgetAlbum(active.id)} />
            : view === 'edit' && active ? <AlbumForm existing={active} busy={busy} notify={notify} onBack={() => setView('album')} onDelete={deleteAlbum}
                onSubmit={async ({ cover, coverExt, ...patch }) => { await updateAlbum(patch, cover, coverExt); setView('album'); notify('Ficha actualizada.'); }} />
            : view === 'camera' && active ? (
              <ErrorBoundary scope="camera" onBack={() => setView('album')} backLabel="Volver al carrete">
                <CameraView album={active} me={me} notify={notify} onBack={() => setView('album')}
                  onCapture={savePhoto} />
              </ErrorBoundary>
            )
            /* Al volver a inicio se suelta el carrete, y con él su canal de
               Realtime: la suscripción cuelga de `active?.id`, así que dejarlo
               puesto mantenía escuchando el último carrete visitado desde una
               pantalla que no lo pinta. No se pierde nada: volver a entrar pasa
               por `openAlbum`, que pide la ficha de todas formas. */
            : active && view !== 'home' ? <AlbumView album={active} me={me} notify={notify} pending={pendingHere}
                onBack={volverAInicio} onShoot={() => setView('camera')} onEdit={() => setView('edit')}
                onRevealNow={revealNow} onLoadMore={loadMorePhotos} onAddFromGallery={pickForActive} />
            : <Home me={me} albums={albums} busy={busy} hasMore={!albumsComplete} loadingMore={loadingMoreAlbums} onMore={loadMoreAlbums}
                onCreate={() => setView('create')} onJoin={() => setView('join')} onOpen={openAlbum} onSettings={() => setView('settings')}
                onCredits={() => setCredits(true)} onCamera={() => goLocal('free-camera')} onGallery={() => goLocal('gallery')}
                onOpenLocal={openLocalAlbum} notify={notify} />}
        </ErrorBoundary>
      </div>

      {/* `role="status"` con `aria-live="polite"`: el aviso se lee en voz alta
          sin interrumpir lo que se estuviera leyendo. Sin esto, quien usa lector
          de pantalla no se enteraba nunca de que algo había fallado. */}
      {toast && (
        <div role="status" aria-live="polite" className="fixed left-1/2 flex items-center kx-toast"
          style={{
            bottom: 26, transform: 'translateX(-50%)', background: C.panel, border: `1px solid ${C.line}`,
            borderLeft: `4px solid ${C.yellow}`, padding: '13px 17px', borderRadius: 6, gap: 11,
            fontSize: 13, color: C.ink, maxWidth: 380, zIndex: 60, boxShadow: C.shadowLift,
            /* Un margen a los lados para que en un móvil estrecho no quede
               pegado a los bordes, y sitio para la barra de gestos de iOS. */
            width: 'calc(100vw - 36px)', marginBottom: 'env(safe-area-inset-bottom, 0px)',
          }}>
          <AlertTriangle size={15} style={{ color: C.yellowInk, flexShrink: 0 }} />{toast}
        </div>
      )}
    </div>
  );
}

/* --------------------------- acceso a la cuenta --------------------- */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASS = 8;

/**
 * LA MARCA ES EL FRONTAL DE LA CÁMARA.
 *
 * Antes eran un logo, dos líneas de mono y un titular sobre el fondo de la
 * página: correcto, pero podía ser el de cualquier aplicación. Aquí el bloque
 * ES la caja —el cartón amarillo, la banda roja cruzándolo y el rótulo en
 * negro—, que es lo que se reconoce antes de leer una sola palabra.
 *
 * El rótulo va en negro y no en rojo a propósito: el rojo de la banda sobre el
 * amarillo no llega al contraste mínimo ni siendo un titular de 52 px. El rojo
 * se queda donde de verdad manda, que es la banda.
 */
const Marca = () => (
  <div style={{ borderRadius: 10, overflow: 'hidden', boxShadow: C.shadowLift, border: '1px solid rgba(22,19,15,0.18)' }}>
    <div style={{ background: C.yellow, padding: '20px 20px 18px' }}>
      <div className="flex items-center justify-between" style={{ gap: 14 }}>
        {/* next/image sirve el logo al tamaño pedido. El original se recortó a
            256 px: a 56 en pantalla, un PNG de 1254 px era casi un mega para
            nada. */}
        <NextImage src={logoImage} alt="" width={54} height={54} priority
          style={{ borderRadius: 11, border: '1px solid rgba(22,19,15,0.22)', flexShrink: 0 }} />
        <span style={{
          fontFamily: MONO, fontSize: 10, letterSpacing: '0.16em', color: '#FFFFFF',
          background: C.brandRed, padding: '6px 10px', borderRadius: 3, flexShrink: 0,
        }}>35 mm</span>
      </div>
      <h1 style={{
        fontFamily: DISPLAY, fontSize: 46, lineHeight: 0.95, marginTop: 16,
        letterSpacing: '-0.03em', color: '#16130F',
      }}>REELUS</h1>
    </div>
    <div className="flex items-center" style={{ background: C.brandRed, padding: '9px 20px', gap: 10 }}>
      <span style={{ fontFamily: MONO, fontSize: 10, letterSpacing: '0.2em', color: '#FFFFFF' }}>
        5 PELÍCULAS · 30 EXP · REVELADO DIFERIDO
      </span>
    </div>
  </div>
);

function AuthGate({ onCredits, onGuest }: CreditsProps & { onGuest: () => void }) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [resent, setResent] = useState(false);
  const [resetSentTo, setResetSentTo] = useState<string | null>(null);

  const isRegister = mode === 'register';
  const isForgot = mode === 'forgot';
  const emailOk = EMAIL_RE.test(email.trim());
  const passOk = password.length >= MIN_PASS;
  const nameOk = name.trim().length >= 2;
  const valid = isForgot ? emailOk : emailOk && passOk && (!isRegister || nameOk);

  function switchTo(next: AuthMode) {
    setMode(next);
    setError(null);
    setPassword('');
  }

  async function submit() {
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    try {
      if (isForgot) {
        await requestPasswordReset(email);
        setResetSentTo(email.trim());
      } else if (isRegister) {
        // Con 'sesion' no hay nada que hacer: onAuthChange entra solo.
        if (await register(email, password, name) === 'confirmar') {
          setSentTo(email.trim());
          setPassword('');
        }
      } else {
        await login(email, password);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo completar la operación.');
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    if (!sentTo) return;
    setBusy(true);
    setError(null);
    try { await resendConfirmation(sentTo); setResent(true); }
    catch (e) { setError(e instanceof Error ? e.message : 'No se pudo reenviar el correo.'); }
    finally { setBusy(false); }
  }

  /* Correo de recuperación enviado. Se responde igual exista o no la cuenta:
   * decir "ese correo no está registrado" delata qué direcciones tienen cuenta. */
  if (resetSentTo) {
    return (
      <div className="pt-10">
        <Marca />
        <Card className="mt-7" style={{ padding: 24 }}>
          <KeyRound size={30} style={{ color: C.yellowInk }} />
          <h2 style={{ fontFamily: DISPLAY, fontSize: 22, marginTop: 16 }}>Mira tu correo</h2>
          <p className="mt-3" style={{ fontSize: 14, color: C.muted, lineHeight: 1.65 }}>
            Si hay una cuenta con{' '}
            <span style={{ fontFamily: MONO, color: C.ink }}>{resetSentTo}</span>, le acaba de llegar
            un enlace para elegir contraseña nueva. Ábrelo en este mismo dispositivo.
          </p>
          <p className="mt-3" style={{ fontSize: 12, color: C.muted, lineHeight: 1.6 }}>
            El enlace caduca en una hora y solo sirve una vez. Si no aparece, mira en spam.
          </p>
          <Btn variant="ghost" className="w-full mt-6"
            onClick={() => { setResetSentTo(null); switchTo('login'); }}>
            Volver a entrar
          </Btn>
        </Card>
        <FirmaAutor onClick={onCredits} />
      </div>
    );
  }

  /* Registro hecho: queda confirmar el correo. El enlace devuelve a la app
   * y la sesión se abre sola, así que desde aquí no hay más que esperar. */
  if (sentTo) {
    return (
      <div className="pt-10">
        <Marca />
        <Card className="mt-7" style={{ padding: 24 }}>
          <MailCheck size={30} style={{ color: C.yellowInk }} />
          <h2 style={{ fontFamily: DISPLAY, fontSize: 22, marginTop: 16 }}>Revisa tu correo</h2>
          <p className="mt-3" style={{ fontSize: 14, color: C.muted, lineHeight: 1.65 }}>
            Hemos enviado un enlace de confirmación a{' '}
            <span style={{ fontFamily: MONO, color: C.ink }}>{sentTo}</span>. Ábrelo en este mismo
            dispositivo y entrarás directo a tus carretes.
          </p>
          <p className="mt-3" style={{ fontSize: 12, color: C.muted, lineHeight: 1.6 }}>
            Si no aparece, mira en spam antes de pedir otro.
          </p>

          {error && <Aviso>{error}</Aviso>}
          {resent && !error && (
            <p role="status" className="mt-5" style={{ fontFamily: MONO, fontSize: 11, letterSpacing: '0.1em', color: C.yellowInk }}>
              CORREO REENVIADO
            </p>
          )}

          <div className="flex mt-6" style={{ gap: 10 }}>
            <Btn variant="ghost" onClick={resend} disabled={busy} className="flex-1">
              {busy ? 'Enviando…' : 'Reenviar'}
            </Btn>
            <Btn variant="ghost" onClick={() => { setSentTo(null); setResent(false); switchTo('login'); }} className="flex-1">
              Ya lo confirmé
            </Btn>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="pt-10">
      <Marca />
      <p className="mt-5" style={{ color: C.muted, fontSize: 15, lineHeight: 1.6 }}>
        Treinta disparos por persona. Sin pantalla de repetir, sin borrar. El carrete se cierra en la fecha
        de revelado, y ese mismo instante es cuando por fin se ve todo.
      </p>

      <Card className="mt-7">
        {isForgot ? (
          <div className="flex items-center" style={{ gap: 10, padding: '15px 16px', borderBottom: `1px solid ${C.line}` }}>
            <KeyRound size={15} style={{ color: C.yellowInk, flexShrink: 0 }} />
            <span style={{ fontFamily: MONO, fontSize: 11, letterSpacing: '0.16em', color: C.yellowInk, textTransform: 'uppercase' }}>
              Recuperar contraseña
            </span>
          </div>
        ) : (
          <div className="flex" style={{ borderBottom: `1px solid ${C.line}` }}>
            {([
              ['login', 'Entrar'],
              ['register', 'Crear cuenta'],
            ] as [AuthMode, string][]).map(([m, label]) => (
              <button type="button" key={m} onClick={() => switchTo(m)} className="flex-1"
                aria-pressed={mode === m}
                style={{
                  fontFamily: MONO, fontSize: 11, letterSpacing: '0.16em', padding: '15px 0',
                  textTransform: 'uppercase', color: mode === m ? C.yellowInk : C.muted,
                  borderBottom: `2px solid ${mode === m ? C.yellow : 'transparent'}`,
                  marginBottom: -1, transition: 'color .2s, border-color .2s',
                }}>{label}</button>
            ))}
          </div>
        )}

        <div style={{ padding: 20 }}>
          {isForgot && (
            <p className="mb-5" style={{ fontSize: 13, color: C.muted, lineHeight: 1.6 }}>
              Escribe el correo con el que entras y te mandamos un enlace para elegir una
              contraseña nueva. Tus carretes no se tocan.
            </p>
          )}

          <div className="flex flex-col" style={{ gap: 20 }}>
            {isRegister && (
              <Field label="Tu nombre" hint="Aparecerá junto a tus fotos cuando se revele el carrete.">
                <input style={inputStyle} value={name} maxLength={24} placeholder="Usuario"
                  autoComplete="name" onChange={(e) => setName(e.target.value)} />
              </Field>
            )}

            <Field label="Correo">
              <input style={inputStyle} type="email" value={email} placeholder="usuario@correo.com"
                autoComplete="email" inputMode="email"
                onChange={(e) => setEmail(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') submit(); }} />
            </Field>

            {!isForgot && (
              <Field label="Contraseña"
                hint={isRegister ? `Mínimo ${MIN_PASS} caracteres.` : undefined}>
                <PasswordField value={password} onChange={setPassword} onEnter={submit}
                  autoComplete={isRegister ? 'new-password' : 'current-password'}
                  placeholder="••••••••" />
              </Field>
            )}
          </div>

          {mode === 'login' && (
            <button type="button" onClick={() => switchTo('forgot')} className="block mt-4"
              style={{ fontSize: 12, color: C.muted, textDecoration: 'underline' }}>
              ¿Has olvidado la contraseña?
            </button>
          )}

          {error && <Aviso>{error}</Aviso>}

          <Btn onClick={submit} disabled={!valid || busy} className="w-full mt-6">
            {busy
              ? (isForgot ? 'Enviando…' : isRegister ? 'Creando cuenta…' : 'Entrando…')
              : isForgot ? 'Enviar enlace' : isRegister ? 'Crear cuenta' : 'Entrar'}
          </Btn>

          <p className="text-center mt-5" style={{ fontSize: 12, color: C.muted, lineHeight: 1.6 }}>
            {isForgot ? (
              <button type="button" onClick={() => switchTo('login')} style={{ color: C.yellowInk, textDecoration: 'underline' }}>
                Volver a entrar
              </button>
            ) : (
              <>
                {isRegister ? '¿Ya tienes cuenta?' : '¿Todavía no tienes cuenta?'}{' '}
                <button type="button" onClick={() => switchTo(isRegister ? 'login' : 'register')}
                  style={{ color: C.yellowInk, textDecoration: 'underline' }}>
                  {isRegister ? 'Inicia sesión' : 'Crea una'}
                </button>
              </>
            )}
          </p>
        </div>
      </Card>

      {/* Como la app móvil sin sesión: la cámara, la galería y los álbumes
          locales funcionan sin cuenta. Lo compartido sí la necesita. */}
      {!isForgot && (
        <Card className="mt-4" style={{ padding: '16px 18px' }}>
          <button type="button" onClick={onGuest} className="w-full flex items-center active:scale-98 text-left" style={{ gap: 12 }}>
            <Camera size={20} style={{ color: C.yellowInk, flexShrink: 0 }} />
            <span className="flex-1 min-w-0">
              <span className="block" style={{ fontSize: 14, color: C.ink }}>Usar solo la cámara, sin cuenta</span>
              <span className="block mt-1" style={{ fontSize: 12, color: C.muted, lineHeight: 1.5 }}>
                Las fotos se revelan y se quedan en este dispositivo. Para los carretes compartidos hace falta cuenta.
              </span>
            </span>
          </button>
        </Card>
      )}

      <Muestrario />
      <FirmaAutor onClick={onCredits} />
    </div>
  );
}

/* ------------------------------ créditos ---------------------------- */
/** Firma discreta al pie. Va en acceso, alta de nombre e inicio. */
function FirmaAutor({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="w-full mt-10 active:scale-98"
      style={{ fontFamily: MONO, fontSize: 10, letterSpacing: '0.22em', color: C.line, padding: 10 }}>
      DESARROLLADA POR EIRAS.DEVX
    </button>
  );
}

function Creditos({ onBack }: SimpleBackProps) {
  const ficha = [
    ['AUTOR', 'eiras.devx'],
    ['TITULACIÓN', 'Técnico Superior en Desarrollo de Aplicaciones Multiplataforma'],
    ['PROYECTO', 'ReelUs · carretes compartidos con revelado diferido'],
    ['STACK', 'Next.js · React · Supabase · Canvas 2D'],
  ];
  return (
    <div>
      <Header title="Créditos" onBack={onBack} />

      <Card>
        <div style={{ background: C.card, padding: '7px 0' }}><Sprockets /></div>

        <div style={{ padding: '28px 22px' }}>
          <div style={{ fontFamily: MONO, fontSize: 10, letterSpacing: '0.3em', color: C.amber }}>
            DESARROLLADA POR
          </div>
          <h2 style={{ fontFamily: DISPLAY, fontSize: 38, lineHeight: 1, marginTop: 12, letterSpacing: '-0.02em' }}>
            eiras<span style={{ color: C.yellowInk }}>.devx</span>
          </h2>
          <p className="mt-4" style={{ fontSize: 14, color: C.muted, lineHeight: 1.65 }}>
            Técnico Superior en Desarrollo de Aplicaciones Multiplataforma. ReelUs nace de una idea
            simple: que una foto valga más cuando no puedes verla al momento.
          </p>

          <div className="mt-7 flex flex-col" style={{ gap: 1, background: C.line, border: `1px solid ${C.line}`, borderRadius: 4, overflow: 'hidden' }}>
            {ficha.map(([k, v]) => (
              <div key={k} style={{ background: C.bg, padding: '13px 15px' }}>
                <div style={{ fontFamily: MONO, fontSize: 9, letterSpacing: '0.18em', color: C.muted }}>{k}</div>
                <div className="mt-1" style={{ fontSize: 13, color: C.ink, lineHeight: 1.5 }}>{v}</div>
              </div>
            ))}
          </div>

          <p className="mt-7" style={{ fontSize: 12, color: C.muted, lineHeight: 1.7 }}>
            Las cinco películas, el grano, la viñeta y la fecha del dorso están calculados a mano sobre
            canvas: no hay filtro de terceros ni imagen que salga del dispositivo antes de tiempo. Y como
            todo pasa por canvas, la foto que se sube va limpia de metadatos: ni GPS, ni modelo de móvil.
          </p>
        </div>

        <div style={{ background: C.card, padding: '7px 0' }}><Sprockets /></div>
      </Card>

      <p className="mt-6 text-center" style={{ fontFamily: MONO, fontSize: 10, letterSpacing: '0.18em', color: C.muted, opacity: 0.7 }}>
        © {new Date().getFullYear()} EIRAS.DEVX
      </p>
    </div>
  );
}

/* ------------------------------ onboarding --------------------------
 *  Solo se llega aquí si la cuenta está abierta pero no tiene nombre:
 *  cuentas anteriores al registro, o un metadato que se perdió por el camino.
 * ------------------------------------------------------------------- */
function Onboarding({ value, onChange, onSubmit, onCredits }: {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onCredits: () => void;
}) {
  return (
    <div className="pt-10">
      <Marca />
      <p className="mt-5" style={{ color: C.muted, fontSize: 15, lineHeight: 1.6 }}>
        Ya casi está. Solo falta cómo quieres que te llamen en los carretes.
      </p>
      <Card className="mt-7" style={{ padding: 20 }}>
        <Field label="Tu nombre" hint="Aparecerá junto a tus fotos cuando se revele el carrete.">
          <input style={inputStyle} value={value} maxLength={24} placeholder="Usuario"
            onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') onSubmit(); }} />
        </Field>
        <Btn onClick={onSubmit} disabled={!value.trim()} className="w-full mt-5">Empezar</Btn>
      </Card>
      <Muestrario />
      <FirmaAutor onClick={onCredits} />
    </div>
  );
}

/* --------------------- contraseña nueva tras el correo ---------------
 *  Se llega aquí volviendo del enlace de recuperación: la sesión ya está
 *  abierta, así que no se pide la contraseña vieja —justamente es la que no
 *  se recuerda—. Se puede saltar: la sesión sigue siendo válida.
 * ------------------------------------------------------------------- */
function NuevaContrasena({ email, onDone, onSkip }: {
  email: string | null;
  onDone: () => void;
  onSkip: () => void;
}) {
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const largoOk = password.length >= MIN_PASS;
  const igualesOk = repeat.length > 0 && password === repeat;
  const valid = largoOk && igualesOk;

  async function submit() {
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    try {
      await updatePassword(password);
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cambiar la contraseña.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="pt-10">
      <Marca />
      <Card className="mt-7" style={{ padding: 24 }}>
        <KeyRound size={30} style={{ color: C.yellowInk }} />
        <h2 style={{ fontFamily: DISPLAY, fontSize: 22, marginTop: 16 }}>Elige una contraseña</h2>
        <p className="mt-3" style={{ fontSize: 14, color: C.muted, lineHeight: 1.65 }}>
          Has entrado desde el enlace de recuperación{email ? <> de <span style={{ fontFamily: MONO, color: C.ink }}>{email}</span></> : null}.
          Escribe la contraseña nueva y ya está.
        </p>

        <div className="flex flex-col mt-6" style={{ gap: 20 }}>
          <Field label="Contraseña nueva" hint={`Mínimo ${MIN_PASS} caracteres.`}>
            <PasswordField value={password} onChange={setPassword} onEnter={submit}
              autoComplete="new-password" placeholder="••••••••" />
          </Field>
          <Field label="Repítela" hint={repeat && !igualesOk ? 'Las dos contraseñas no coinciden.' : undefined}>
            <PasswordField value={repeat} onChange={setRepeat} onEnter={submit}
              autoComplete="new-password" placeholder="••••••••" />
          </Field>
        </div>

        {error && <Aviso>{error}</Aviso>}

        <Btn onClick={submit} disabled={!valid || busy} className="w-full mt-6">
          {busy ? 'Guardando…' : 'Guardar contraseña'}
        </Btn>
        <button type="button" onClick={onSkip} className="w-full text-center mt-5"
          style={{ fontSize: 12, color: C.muted, textDecoration: 'underline' }}>
          Ahora no, ir a mis carretes
        </button>
      </Card>
    </div>
  );
}

/* ------------------------------- ajustes ---------------------------- */
function Ajustes({ me, account, onBack, onRenamed, onSignOut, onSignIn, onCredits, notify }: {
  /** Los dos a `null` en el modo sin cuenta: solo aspecto y dispositivo. */
  me: Identity | null;
  account: Account | null;
  onBack: () => void;
  onRenamed: (name: string) => Promise<void>;
  onSignOut: () => Promise<void>;
  onSignIn: () => void;
  onCredits: () => void;
  notify: Notify;
}) {
  const [name, setName] = useState(me?.name ?? '');
  const [keepOriginals, setKeepOriginals] = useState(readKeepOriginals);
  const [confirmClear, setConfirmClear] = useState(false);
  const [savingName, setSavingName] = useState(false);
  // Se lee al montar y no en el render inicial de la app: aquí ya estamos en el
  // navegador, así que localStorage existe y no hay nada que rehidratar.
  const [theme, setTheme] = useState(readTheme);

  const [actual, setActual] = useState('');
  const [nueva, setNueva] = useState('');
  const [repeat, setRepeat] = useState('');
  const [savingPass, setSavingPass] = useState(false);
  const [passError, setPassError] = useState<string | null>(null);

  const nameChanged = !!me && name.trim() !== me.name && name.trim().length >= 2;
  const largoOk = nueva.length >= MIN_PASS;
  const igualesOk = repeat.length > 0 && nueva === repeat;
  // Sin correo no hay con qué revalidar la contraseña actual. No debería pasar
  // con cuentas de correo y contraseña, pero el tipo admite null.
  const puedeCambiarPass = !!account?.email;
  const passValid = puedeCambiarPass && actual.length > 0 && largoOk && igualesOk;

  async function guardarNombre() {
    if (!nameChanged || savingName) return;
    setSavingName(true);
    try {
      await onRenamed(name.trim());
      notify('Nombre actualizado.');
    } catch (e) {
      notify(e instanceof Error ? e.message : 'No se pudo guardar tu nombre.');
    } finally {
      setSavingName(false);
    }
  }

  async function guardarContrasena() {
    if (!passValid || savingPass) return;
    if (!account?.email) return;
    setSavingPass(true);
    setPassError(null);
    try {
      // Primero se comprueba la actual: tener la sesión abierta no debería
      // bastar para quedarse con la cuenta de otro.
      await verifyPassword(account.email, actual);
      await updatePassword(nueva);
      setActual(''); setNueva(''); setRepeat('');
      notify('Contraseña cambiada.');
    } catch (e) {
      setPassError(e instanceof Error ? e.message : 'No se pudo cambiar la contraseña.');
    } finally {
      setSavingPass(false);
    }
  }

  return (
    <div>
      <Header title="Ajustes" onBack={onBack} />

      {!me || !account ? (
        <Card style={{ padding: 20, marginBottom: 14 }}>
          <Rotulo icon={<UserRound size={14} />}>Sin cuenta</Rotulo>
          <p style={{ fontSize: 13, color: C.muted, lineHeight: 1.6 }}>
            Estás usando solo la cámara: tus fotos y álbumes se guardan en este dispositivo. Con una cuenta
            puedes además crear carretes compartidos, unirte con un código y subir fotos de tu galería.
          </p>
          <Btn onClick={onSignIn} className="w-full mt-5">Entrar o crear cuenta</Btn>
        </Card>
      ) : (<>
      {/* ficha de la cuenta */}
      <Card className="flex items-center" style={{ gap: 14, padding: 18, marginBottom: 14 }}>
        <Avatar uid={me.uid} name={me.name} size={46} />
        <div className="min-w-0">
          <div className="truncate" style={{ fontSize: 16, color: C.ink }}>{me.name}</div>
          <div className="truncate mt-1" style={{ fontFamily: MONO, fontSize: 11, color: C.muted }}>
            {account.email || 'Sin correo'}
          </div>
        </div>
      </Card>

      {/* nombre */}
      <Card style={{ padding: 20, marginBottom: 14 }}>
        <Rotulo icon={<UserRound size={14} />}>Perfil</Rotulo>
        <Field label="Tu nombre" hint="Es el que aparece junto a tus fotos en los carretes revelados.">
          <input style={inputStyle} value={name} maxLength={24} placeholder="Usuario"
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') guardarNombre(); }} />
        </Field>
        <Btn onClick={guardarNombre} disabled={!nameChanged || savingName} className="w-full mt-5">
          {savingName ? 'Guardando…' : 'Guardar nombre'}
        </Btn>
      </Card>
      </>)}

      {/* aspecto */}
      <Card style={{ padding: 20, marginBottom: 14 }}>
        <Rotulo icon={<SunMoon size={14} />}>Aspecto</Rotulo>
        <p style={{ fontSize: 13, color: C.muted, lineHeight: 1.6 }}>
          En claro la app se viste como la cámara desechable: blanco de estudio, amarillo
          de marca, la banda roja y el negro del cuerpo. En oscuro sigue siendo el cuarto
          de revelado de siempre.
        </p>
        <div className="flex mt-5" style={{ gap: 8 }}>
          {THEMES.map((t) => {
            const on = theme === t.id;
            const Icono = t.id === 'claro' ? Sun : t.id === 'oscuro' ? Moon : SunMoon;
            return (
              <button type="button" key={t.id} onClick={() => { saveTheme(t.id); setTheme(t.id); }}
                aria-pressed={on}
                className="flex-1 flex flex-col items-center active:scale-95"
                style={{
                  gap: 7, padding: '13px 4px', borderRadius: 4,
                  border: `1px solid ${on ? C.yellow : C.line}`,
                  background: on ? C.tintYellow : 'transparent',
                  color: on ? C.yellowInk : C.muted, transition: 'all .15s',
                }}>
                <Icono size={17} />
                <span style={{ fontFamily: MONO, fontSize: 10, letterSpacing: '0.1em' }}>{t.name.toUpperCase()}</span>
                <span style={{ fontSize: 10, color: C.muted, lineHeight: 1.3, textAlign: 'center' }}>{t.hint}</span>
              </button>
            );
          })}
        </div>
      </Card>

      {/* este dispositivo: lo que en la app está en Perfil */}
      <Card style={{ padding: 20, marginBottom: 14 }}>
        <Rotulo icon={<HardDrive size={14} />}>Este dispositivo</Rotulo>
        <Toggle checked={keepOriginals}
          onChange={(on) => { setKeepOriginals(on); saveKeepOriginals(on); }}
          title="Conservar originales"
          hint="Guarda también la foto sin revelar de cada disparo de la cámara libre. Solo en este dispositivo; nunca se sube." />
        {me && (
          <Btn variant="ghost" className="w-full mt-5"
            onClick={() => { olvidarTodasLasFotos(); notify('Se han borrado las copias temporales de fotos compartidas.'); }}>
            Borrar caché de fotos compartidas
          </Btn>
        )}
        <Btn variant="ghost" className="w-full mt-3" style={{ color: C.red, borderColor: C.redSoft }}
          onClick={() => setConfirmClear(true)}>
          Borrar galería y álbumes locales
        </Btn>
      </Card>

      {confirmClear && (
        <ConfirmSheet title="Borrar lo local" action="Borrar todo" danger onClose={() => setConfirmClear(false)}
          message="Se borran de este dispositivo todas las fotos de la galería y los álbumes locales. Lo que ya subiste a un carrete compartido no se toca. No se puede deshacer."
          onConfirm={async () => {
            try { await clearLocal(); notify('Galería y álbumes locales borrados.'); }
            catch (e) { notify(e instanceof Error ? e.message : 'No se pudo borrar.'); }
            setConfirmClear(false);
          }} />
      )}

      {me && account && (<>
      {/* avisos */}
      <AjusteAvisos notify={notify} />

      {/* contraseña */}
      <Card style={{ padding: 20, marginBottom: 14 }}>
        <Rotulo icon={<KeyRound size={14} />}>Contraseña</Rotulo>
        {puedeCambiarPass ? (
          <>
            <div className="flex flex-col" style={{ gap: 20 }}>
              <Field label="Contraseña actual">
                <PasswordField value={actual} onChange={setActual}
                  autoComplete="current-password" placeholder="••••••••" />
              </Field>
              <Field label="Contraseña nueva" hint={`Mínimo ${MIN_PASS} caracteres.`}>
                <PasswordField value={nueva} onChange={setNueva}
                  autoComplete="new-password" placeholder="••••••••" />
              </Field>
              <Field label="Repite la nueva" hint={repeat && !igualesOk ? 'Las dos contraseñas no coinciden.' : undefined}>
                <PasswordField value={repeat} onChange={setRepeat} onEnter={guardarContrasena}
                  autoComplete="new-password" placeholder="••••••••" />
              </Field>
            </div>
            {passError && <Aviso>{passError}</Aviso>}
            <Btn onClick={guardarContrasena} disabled={!passValid || savingPass} className="w-full mt-5">
              {savingPass ? 'Cambiando…' : 'Cambiar contraseña'}
            </Btn>
          </>
        ) : (
          <p style={{ fontSize: 13, color: C.muted, lineHeight: 1.6 }}>
            Esta cuenta no tiene un correo asociado, así que no se puede cambiar la contraseña desde aquí.
          </p>
        )}
      </Card>

      {/* sesión */}
      <Card style={{ padding: 20 }}>
        <Rotulo icon={<LogOut size={14} />}>Sesión</Rotulo>
        <p style={{ fontSize: 13, color: C.muted, lineHeight: 1.6 }}>
          Tus carretes y tus fotos siguen donde están: al volver a entrar los tienes igual. Las fotos que
          estuvieran esperando a subir se retoman al volver a entrar con esta cuenta. Tu galería local se
          queda en este dispositivo: bórrala arriba si no es tuyo.
        </p>
        <Btn variant="ghost" onClick={onSignOut} className="w-full mt-5 flex items-center justify-center" style={{ gap: 8 }}>
          <LogOut size={15} /> Cerrar sesión
        </Btn>
      </Card>
      </>)}

      <FirmaAutor onClick={onCredits} />
    </div>
  );
}

/* --------------------------------- home ----------------------------- */
type HomeFilter = 'todos' | 'locales' | 'compartidos';
type HomeSheet = { kind: 'crear' } | { kind: 'nombre-local' } | null;

function Home({ me, albums, busy, hasMore, loadingMore, onMore, onCreate, onJoin, onOpen, onSettings, onCredits, onCamera, onGallery, onOpenLocal, onSignIn, notify }: {
  /** `null` en el modo sin cuenta: solo lo local. */
  me: Identity | null;
  albums: Album[];
  busy: boolean;
  /** Quedan carretes por traer: la última página vino llena. */
  hasMore: boolean;
  loadingMore: boolean;
  onMore: () => void;
  onCreate: () => void;
  onJoin: () => void;
  onOpen: (id: string) => void;
  onSettings: () => void;
  onCredits: () => void;
  /** La cámara libre y la galería: las pestañas Cámara y Galería de la app. */
  onCamera: () => void;
  onGallery: () => void;
  onOpenLocal: (id: string) => void;
  onSignIn?: () => void;
  notify: Notify;
}) {
  const [filter, setFilter] = useState<HomeFilter>('todos');
  const [sheet, setSheet] = useState<HomeSheet>(null);
  const [locals] = useLocalData(listLocalAlbums, [] as LocalAlbumSummary[]);

  /* El panel mezcla, como el de la app: primero lo que está en el bote (lo
   * vivo), luego lo local y lo revelado, y lo eliminado al final. */
  type Entry = { kind: 'shared'; album: Album; rank: number } | { kind: 'local'; summary: LocalAlbumSummary; rank: number };
  const shared: Entry[] = me ? albums.map((album) => {
    const st = albumStatus(album, me);
    return { kind: 'shared', album, rank: album.deletedAt ? 3 : st.revealed ? 2 : 0 };
  }) : [];
  const local: Entry[] = locals.map((summary) => ({ kind: 'local', summary, rank: 1 }));
  const entries = (filter === 'locales' ? local : filter === 'compartidos' ? shared : [...shared, ...local])
    // `sort` es estable: dentro de cada grupo se mantiene el orden de llegada.
    .sort((a, b) => a.rank - b.rank);

  const sinRevelar = shared.filter((e) => e.rank === 0).length;
  const resumen = `${locals.length} ${locals.length === 1 ? 'local' : 'locales'}`
    + (me ? ` · ${albums.length} ${albums.length === 1 ? 'compartido' : 'compartidos'}` : '')
    + (sinRevelar > 0 ? ` · ${sinRevelar} sin revelar` : '');

  function chooseCreate(id: string) {
    if (id === 'local') setSheet({ kind: 'nombre-local' });
    else { setSheet(null); onCreate(); }
  }

  return (
    <div>
      {/* La cabecera es el frontal de la caja en pequeño: cartón amarillo,
          banda roja y el nombre en negro. Es lo primero que se ve al abrir. */}
      <div className="mb-7" style={{
        borderRadius: 9, overflow: 'hidden', boxShadow: C.shadow,
        border: '1px solid rgba(22,19,15,0.18)',
      }}>
        <div className="flex items-center justify-between" style={{ background: C.yellow, gap: 12, padding: '14px 15px' }}>
          <div className="flex items-center min-w-0" style={{ gap: 12 }}>
            <NextImage src={logoImage} alt="" width={40} height={40}
              style={{ borderRadius: 9, border: '1px solid rgba(22,19,15,0.22)', flexShrink: 0 }} />
            <div className="min-w-0">
              <div className="truncate" style={{ fontFamily: MONO, fontSize: 10, letterSpacing: '0.22em', color: 'rgba(22,19,15,0.72)' }}>
                {me ? `HOLA, ${me.name.toUpperCase()}` : 'SIN CUENTA · SOLO ESTE DISPOSITIVO'}
              </div>
              <h1 style={{ fontFamily: DISPLAY, fontSize: 26, marginTop: 4, letterSpacing: '-0.02em', color: '#16130F' }}>
                TUS CARRETES
              </h1>
            </div>
          </div>
          <button type="button" onClick={onSettings} className="flex items-center justify-center active:scale-90 shrink-0"
            style={{
              width: 38, height: 38, borderRadius: 5, color: '#16130F',
              border: '1px solid rgba(22,19,15,0.25)', background: 'rgba(255,255,255,0.28)',
            }} aria-label="Ajustes">
            <Settings size={17} />
          </button>
        </div>
        <div style={{ background: C.brandRed, height: 6 }} />
      </div>

      {/* La cámara libre y la galería, como las dos primeras pestañas de la app. */}
      <div className="grid grid-cols-2 mb-3" style={{ gap: 10 }}>
        {([
          { key: 'camara', icon: <Camera size={19} />, title: 'Cámara', hint: 'Dispara y revela', onClick: onCamera },
          { key: 'galeria', icon: <Images size={19} />, title: 'Galería', hint: 'En este dispositivo', onClick: onGallery },
        ] as const).map((a) => (
          <button type="button" key={a.key} onClick={a.onClick} className="text-left active:scale-98 kx-lift"
            style={{ padding: '13px 15px 12px', borderRadius: 8, background: C.panel, border: `1px solid ${C.line}`, color: C.ink, boxShadow: C.shadow }}>
            <span className="flex" style={{ color: C.yellowInk }}>{a.icon}</span>
            <div style={{ fontFamily: DISPLAY, fontSize: 15, marginTop: 8, letterSpacing: '0.02em', textTransform: 'uppercase' }}>{a.title}</div>
            <div style={{ fontFamily: MONO, fontSize: 10, letterSpacing: '0.06em', marginTop: 4, color: C.muted }}>{a.hint}</div>
          </button>
        ))}
      </div>

      {/* Las dos entradas a los carretes, en el mismo peso visual que tienen de
          verdad: crear es lo normal, unirse es lo que se hace con un código en
          la mano. Crear pregunta si es local o compartido, como en la app. */}
      <div className="grid grid-cols-2 mb-6" style={{ gap: 10 }}>
        {([
          { key: 'crear', icon: <Plus size={19} />, title: 'Nuevo carrete', hint: 'Local o compartido', onClick: () => setSheet({ kind: 'crear' }), solid: true },
          { key: 'unirme', icon: <Users size={19} />, title: 'Unirme', hint: 'Con un código de 6', onClick: onJoin, solid: false },
        ] as const).map((a) => (
          <button type="button" key={a.key} onClick={a.onClick} className="text-left active:scale-98 kx-lift"
            style={{
              padding: '15px 15px 14px', borderRadius: 8,
              background: a.solid ? C.yellow : C.panel,
              border: `1px solid ${a.solid ? C.yellow : C.line}`,
              color: a.solid ? C.onYellow : C.ink, boxShadow: C.shadow,
            }}>
            <span className="flex" style={{ color: a.solid ? C.onYellow : C.yellowInk }}>{a.icon}</span>
            <div style={{ fontFamily: DISPLAY, fontSize: 15, marginTop: 10, letterSpacing: '0.02em', textTransform: 'uppercase' }}>
              {a.title}
            </div>
            <div style={{
              fontFamily: MONO, fontSize: 10, letterSpacing: '0.06em', marginTop: 4,
              color: a.solid ? 'rgba(22,19,15,0.62)' : C.muted,
            }}>{a.hint}</div>
          </button>
        ))}
      </div>

      {/* Filtro y recuento, como el panel de la app. */}
      <div className="flex items-center justify-between mb-4" style={{ gap: 10 }}>
        <div className="flex" style={{ gap: 6 }}>
          {([['todos', 'Todos'], ['locales', 'Locales'], ['compartidos', 'Compartidos']] as [HomeFilter, string][]).map(([id, label]) => (
            <button type="button" key={id} onClick={() => setFilter(id)} aria-pressed={filter === id}
              style={{
                fontFamily: MONO, fontSize: 10, letterSpacing: '0.1em', padding: '7px 10px', borderRadius: 999,
                border: `1px solid ${filter === id ? C.yellow : C.line}`,
                background: filter === id ? C.tintYellow : 'transparent',
                color: filter === id ? C.yellowInk : C.muted, textTransform: 'uppercase',
              }}>{label}</button>
          ))}
        </div>
      </div>
      <p className="mb-4" style={{ fontFamily: MONO, fontSize: 10, letterSpacing: '0.06em', color: C.muted }}>{resumen}</p>

      {!me && filter !== 'locales' && (
        <div className="flex items-center mb-4" style={{ gap: 12, padding: '13px 15px', borderRadius: 8, border: `1px dashed ${C.line}`, background: C.panel }}>
          <p className="flex-1" style={{ fontSize: 12, color: C.muted, lineHeight: 1.5 }}>
            Inicia sesión para ver aquí también los carretes compartidos con tu gente.
          </p>
          {onSignIn && <Btn variant="ghost" onClick={onSignIn}>Entrar</Btn>}
        </div>
      )}

      {busy && <Loader2 size={20} className="animate-spin mx-auto my-8" style={{ color: C.muted }} />}

      {!busy && entries.length === 0 && (
        <div className="text-center" style={{
          border: `1px dashed ${C.line}`, borderRadius: 8, padding: '36px 24px', background: C.panel,
        }}>
          <Camera size={30} style={{ color: C.yellowInk, margin: '0 auto 16px' }} />
          <div style={{ fontFamily: DISPLAY, fontSize: 17, color: C.ink }}>NADA EN LA MOCHILA</div>
          <p className="mt-3" style={{ color: C.muted, fontSize: 14, lineHeight: 1.6 }}>
            {filter === 'locales'
              ? 'Un carrete local es un álbum privado con fotos de tu galería, solo en este dispositivo.'
              : 'Carga tu primer carrete, ponle fecha de revelado y pasa el código a tu gente. Hasta esa fecha nadie ve nada.'}
          </p>
          <Btn onClick={() => (filter === 'locales' ? setSheet({ kind: 'nombre-local' }) : setSheet({ kind: 'crear' }))}
            className="mt-6 inline-flex items-center justify-center" style={{ gap: 8 }}>
            <Plus size={16} /> Cargar un carrete
          </Btn>
        </div>
      )}

      <div className="flex flex-col" style={{ gap: 14 }}>
        {entries.map((e, i) => e.kind === 'local'
          ? <LocalAlbumCard key={`l-${e.summary.album.id}`} summary={e.summary} index={i} onOpen={onOpenLocal} />
          : me && <SharedAlbumCard key={e.album.id} album={e.album} me={me} index={i} onOpen={onOpen} />)}
      </div>

      {/* Solo si la última página vino llena. Sin esto, quien pasara de veinte
          carretes perdía los más antiguos sin ningún aviso: no había nada que
          pulsar, simplemente no estaban. */}
      {me && filter !== 'locales' && hasMore && albums.length > 0 && (
        <Btn variant="ghost" onClick={onMore} disabled={loadingMore} className="w-full mt-4">
          {loadingMore ? 'Rebobinando…' : 'Ver más carretes'}
        </Btn>
      )}

      <Muestrario />
      <FirmaAutor onClick={onCredits} />

      {sheet?.kind === 'crear' && (
        <ChoiceSheet title="Nuevo carrete" onClose={() => setSheet(null)} onChoose={chooseCreate}
          choices={[
            { id: 'local', label: 'Local', hint: 'Solo en este dispositivo, con fotos de tu galería' },
            { id: 'compartido', label: 'Compartido', hint: me ? 'Con código para tu gente y fecha de revelado' : 'Necesita cuenta' },
          ]} />
      )}
      {sheet?.kind === 'nombre-local' && (
        <PromptSheet title="Nuevo carrete local" label="Nombre (privado, solo en este dispositivo)" action="Crear"
          onClose={() => setSheet(null)}
          onSubmit={async (name) => {
            try {
              const album = await createLocalAlbum(name);
              setSheet(null);
              onOpenLocal(album.id);
            } catch (err) { notify(err instanceof Error ? err.message : 'No se pudo crear el carrete.'); }
          }} />
      )}
    </div>
  );
}

/** Un carrete local en el panel: el bote rojo de la app, "LOCAL". */
function LocalAlbumCard({ summary, index, onOpen }: { summary: LocalAlbumSummary; index: number; onOpen: (id: string) => void }) {
  const { album, count, coverPhotoId } = summary;
  return (
    <button type="button" onClick={() => onOpen(album.id)} className="text-left active:scale-98 w-full kx-lift kx-rise"
      style={{
        background: C.panel, border: `1px solid ${C.line}`, borderRadius: 8, overflow: 'hidden', boxShadow: C.shadow,
        '--kx-delay': `${Math.min(index, 5) * 45}ms`,
      } as React.CSSProperties}>
      <div style={{ height: 4, background: C.brandRed }} />
      {coverPhotoId ? (
        <div className="relative" style={{ height: 122, background: '#000' }}>
          <LocalImage photoId={coverPhotoId} />
          <div className="absolute inset-x-0 bottom-0" style={{ height: 76, background: 'linear-gradient(to top, rgba(8,6,5,0.82), transparent)' }} />
          <div className="absolute truncate" style={{ left: 16, bottom: 12, right: 16, fontFamily: DISPLAY, fontSize: 19, color: '#fff' }}>{album.name}</div>
        </div>
      ) : (
        <div style={{ background: C.card, padding: '7px 0' }}><Sprockets /></div>
      )}
      <div style={{ padding: '15px 18px' }}>
        <div className="flex items-center justify-between" style={{ gap: 12 }}>
          {coverPhotoId
            ? <span style={{ fontFamily: MONO, fontSize: 10, letterSpacing: '0.14em', color: C.red }}>LOCAL · SOLO EN ESTE DISPOSITIVO</span>
            : <span className="truncate" style={{ fontFamily: DISPLAY, fontSize: 17 }}>{album.name}</span>}
          <Badge bg={C.tintRed} fg={C.red}>LOCAL</Badge>
        </div>
        <div className="flex items-center mt-3" style={{ gap: 14, fontFamily: MONO, fontSize: 11, color: C.muted }}>
          <FolderOpen size={13} />
          <span>{count === 0 ? 'Vacío: añade fotos de tu galería' : count === 1 ? '1 foto' : `${count} fotos`}</span>
        </div>
      </div>
    </button>
  );
}

/** Un carrete compartido en el panel. */
function SharedAlbumCard({ album: a, me, index: i, onOpen }: { album: Album; me: Identity; index: number; onOpen: (id: string) => void }) {
  const st = albumStatus(a, me);
  const gone = !!a.deletedAt;
  const badge = gone
    ? { text: 'ELIMINADO', bg: C.tintRed, fg: C.red, stripe: C.red }
    : st.revealed
    ? { text: 'REVELADO', bg: C.tintYellow, fg: C.yellowInk, stripe: C.yellow }
    : st.datePassed
      ? { text: 'ESPERANDO', bg: C.tintAmber, fg: C.amber, stripe: C.amber }
      : { text: 'EN EL BOTE', bg: C.tintMuted, fg: C.muted, stripe: C.line };
  return (
    <button type="button" onClick={() => onOpen(a.id)} className="text-left active:scale-98 w-full kx-lift kx-rise"
      style={{
        background: C.panel, border: `1px solid ${gone ? C.redSoft : C.line}`,
        borderRadius: 8, overflow: 'hidden', opacity: gone ? 0.72 : 1, boxShadow: C.shadow,
        /* La cascada se corta al sexto: más abajo ya no se ve entrar
           nada y solo serviría para retrasar lo que sí se ve. */
        '--kx-delay': `${Math.min(i, 5) * 45}ms`,
      } as React.CSSProperties}>
      {/* El filo de color dice el estado antes de leer el distintivo. */}
      <div style={{ height: 4, background: badge.stripe }} />

      {a.cover ? (
        <div className="relative" style={{ height: 122 }}>
          <img src={a.cover} alt="" loading="lazy" decoding="async"
            className="w-full h-full" style={{ objectFit: 'cover' }} />
          {/* Degradado bajo el título: sobre una portada clara, el texto
              blanco con sombra seguía sin leerse. */}
          <div className="absolute inset-x-0 bottom-0" style={{
            height: 76, background: 'linear-gradient(to top, rgba(8,6,5,0.82), transparent)',
          }} />
          <div className="absolute truncate" style={{
            left: 16, bottom: 12, right: 16, fontFamily: DISPLAY, fontSize: 19, color: '#fff',
          }}>{a.name}</div>
        </div>
      ) : (
        <div style={{ background: C.card, padding: '7px 0' }}><Sprockets /></div>
      )}

      <div style={{ padding: '15px 18px' }}>
        <div className="flex items-center justify-between" style={{ gap: 12 }}>
          {a.cover ? (
            <div className="flex items-center">
              {a.members.slice(0, 4).map((m, k) => (
                <div key={m.uid} style={{ marginLeft: k === 0 ? 0 : -8 }}>
                  <Avatar uid={m.uid} name={m.name} size={26} dim={!st.counts[m.uid]} />
                </div>
              ))}
              {a.members.length > 4 && (
                <span style={{ fontFamily: MONO, fontSize: 11, color: C.muted, marginLeft: 8 }}>+{a.members.length - 4}</span>
              )}
            </div>
          ) : (
            <span className="truncate" style={{ fontFamily: DISPLAY, fontSize: 17 }}>{a.name}</span>
          )}
          <Badge bg={badge.bg} fg={badge.fg}>{badge.text}</Badge>
        </div>

        {a.description && <p className="mt-2 truncate" style={{ fontSize: 13, color: C.muted }}>{a.description}</p>}

        <div className="flex items-center mt-3 flex-wrap" style={{ gap: 14, fontFamily: MONO, fontSize: 11, color: C.muted }}>
          <span>#{a.code}</span>
          <span>{a.members.length} {a.members.length === 1 ? 'persona' : 'personas'}</span>
          <span>{st.total} disparos</span>
        </div>

        {/* Cuánto carrete te queda A TI. Es el dato que decide si entras
            a disparar, y en una línea de texto pasaba desapercibido. */}
        {!gone && (
          <div className="mt-4">
            <div className="flex items-center justify-between mb-2" style={{ fontFamily: MONO, fontSize: 10, letterSpacing: '0.1em' }}>
              <span style={{ color: C.muted }}>TU CARRETE</span>
              <span style={{ color: st.left <= 0 ? C.red : C.yellowInk }}>
                {st.left <= 0 ? 'GASTADO' : `${st.left} DISPAROS`}
              </span>
            </div>
            <Barra value={st.mine} max={a.limit} />
          </div>
        )}

        {gone ? (
          <p className="mt-3" style={{ fontSize: 12, color: C.red, lineHeight: 1.5 }}>
            Quien lo creó lo eliminó. Ya no se puede entrar.
          </p>
        ) : (
          <>
            {!st.datePassed && <div className="mt-4"><Countdown target={a.revealAt} /></div>}
            {st.datePassed && !st.revealed && (
              <p className="mt-3" style={{ fontSize: 12, color: C.amber, lineHeight: 1.5 }}>
                Falta que {listNames(st.missing)} {st.missing.length === 1 ? 'dispare' : 'disparen'}.
              </p>
            )}
          </>
        )}
      </div>
    </button>
  );
}

/* --------------------- crear / editar ficha ------------------------- */
function AlbumForm({ existing, busy, onBack, onSubmit, onDelete, notify }: {
  existing?: Album;
  busy: boolean;
  onBack: () => void;
  onSubmit: (values: AlbumFormValues) => void | Promise<void>;
  onDelete?: () => void | Promise<void>;
  notify: Notify;
}) {
  const isEdit = !!existing;
  const defaultDate = () => {
    const d = new Date(Date.now() + 7 * 86400000);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T20:00`;
  };

  const [name, setName] = useState(existing?.name || '');
  const [description, setDescription] = useState(existing?.description || '');
  const [when, setWhen] = useState(existing ? toLocalInput(existing.revealAt) : defaultDate);
  const [limit, setLimit] = useState(existing?.limit || 30);
  const [film, setFilm] = useState(existing?.film || 'libre');
  const [allowIncomplete, setAllowIncomplete] = useState(existing ? existing.allowIncomplete !== false : true);
  const [requirePhotoToView, setRequirePhotoToView] = useState(existing?.requirePhotoToView === true);
  const [dateStamp, setDateStamp] = useState(existing?.dateStamp || 'clasico');
  /* La portada que ya tiene el carrete llega como URL firmada; la recién
   * elegida es un blob local. Se guardan los dos por separado porque solo el
   * blob se sube, y su object URL hay que revocarlo o la imagen entera se queda
   * retenida en memoria hasta recargar la página. */
  const [cover, setCover] = useState<CoverPreview | null>(() => (existing?.cover ? { url: existing.cover, blob: null, ext: null } : null));
  const coverRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => () => { if (cover?.blob && cover.url) URL.revokeObjectURL(cover.url); }, [cover]);

  const [confirmDelete, setConfirmDelete] = useState(false);

  const revealAt = new Date(when).getTime();
  const valid = name.trim().length > 1 && !isNaN(revealAt);
  /* La hora de abrir el formulario, no la de cada render: lo único que decide
   * es si el carrete ya estaba revelado al entrar a editarlo. */
  const [openedAt] = useState(() => Date.now());
  const revealed = existing && openedAt >= existing.revealAt;

  async function onCoverFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    let source: ImageBitmap | HTMLImageElement | null = null;
    try {
      source = await decodeImageFile(file);
      const encoded = await makeCover(source);
      if (!encoded) { notify('No se pudo preparar esa portada.'); return; }
      setCover((previo) => {
        if (previo?.blob && previo.url) URL.revokeObjectURL(previo.url);
        return { url: URL.createObjectURL(encoded.blob), blob: encoded.blob, ext: encoded.ext };
      });
    } catch { notify('No se pudo leer esa imagen.'); }
    finally { releaseImage(source); }
  }

  return (
    <div>
      <Header title={isEdit ? 'Editar ficha' : 'Nuevo carrete'} onBack={onBack} />

      <Card>
        <button type="button" onClick={() => coverRef.current?.click()} className="relative w-full block active:scale-98"
          style={{ height: cover ? 150 : 92, background: C.card, borderBottom: `1px solid ${C.line}` }}>
          {cover && <img src={cover.url} alt="" decoding="async" className="w-full h-full" style={{ objectFit: 'cover' }} />}
          <div className="absolute inset-0 flex flex-col items-center justify-center" style={{ gap: 7 }}>
            {cover ? (
              <span style={{
                fontFamily: MONO, fontSize: 10, letterSpacing: '0.14em', color: C.ink,
                background: 'rgba(19,16,16,0.72)', padding: '7px 12px', borderRadius: 3,
              }}>CAMBIAR PORTADA</span>
            ) : (
              <>
                <Upload size={18} style={{ color: C.muted }} />
                <span style={{ fontFamily: MONO, fontSize: 10, letterSpacing: '0.14em', color: C.muted }}>AÑADIR PORTADA</span>
              </>
            )}
          </div>
        </button>
        <input ref={coverRef} type="file" accept="image/*" onChange={onCoverFile} className="hidden" />

        <div style={{ padding: 20 }}>
          <div className="flex flex-col" style={{ gap: 22 }}>
            <Field label="Nombre del carrete">
              <input style={inputStyle} value={name} maxLength={40} placeholder="Boda de Marta"
                onChange={(e) => setName(e.target.value)} />
            </Field>

            <Field label="Descripción" hint="Qué es este carrete y para quién. Se ve antes del revelado.">
              <textarea style={{ ...inputStyle, minHeight: 84, resize: 'vertical', lineHeight: 1.5 }}
                value={description} maxLength={280}
                placeholder="Tres días en Cádiz con la cuadrilla. Una foto por momento, sin repetir."
                onChange={(e) => setDescription(e.target.value)} />
              <div className="text-right mt-1" style={{ fontFamily: MONO, fontSize: 10, color: C.muted }}>
                {description.length}/280
              </div>
            </Field>

            <Field label="Película del carrete" hint={
              film === 'libre'
                ? 'Cada persona elige su película en cada disparo.'
                : `Todo el mundo dispara con ${filmById(film).name}: ${filmById(film).tag.toLowerCase()}.`
            }>
              <FilmGrid value={film} onChange={setFilm} includeFree />
            </Field>

            <Field label="Fecha de revelado"
              hint={revealed
                ? 'Este carrete ya está revelado; la fecha es solo histórica.'
                : 'A esa hora el carrete se cierra: no entran más fotos y se ve todo de golpe.'}>
              <input type="datetime-local" style={inputStyle} value={when} onChange={(e) => setWhen(e.target.value)} />
            </Field>

            <Field label="Gente que no dispara">
              <Toggle
                checked={allowIncomplete}
                onChange={setAllowIncomplete}
                title={allowIncomplete ? 'Revelar aunque falte gente' : 'Esperar a que dispare todo el mundo'}
                hint={allowIncomplete
                  ? 'Llegada la fecha se revela igual, aunque alguien no haya subido ninguna foto.'
                  : 'Si alguien no ha subido ninguna foto, el álbum sigue cerrado. Solo esa persona conserva prórroga para disparar; el resto ya no puede.'}
              />
            </Field>

            <Field label="Quien no ha disparado">
              <Toggle
                checked={!requirePhotoToView}
                onChange={(v) => setRequirePhotoToView(!v)}
                title={requirePhotoToView ? 'Hay que aportar para mirar' : 'Todo el mundo ve el revelado'}
                hint={requirePhotoToView
                  ? 'Quien no haya subido ninguna foto no verá las de los demás, ni siquiera con el carrete revelado. Le basta con subir una para abrirlo.'
                  : 'Al revelarse, cualquiera del carrete ve todas las fotos aunque no haya disparado.'}
              />
            </Field>

            <Field label="Fecha grabada en la foto"
              hint={dateStamp === 'ninguno'
                ? 'Las fotos saldrán limpias, sin fecha impresa.'
                : 'Se graba en la esquina al disparar, como el dorso de fecha de una desechable.'}>
              <DateStampGrid value={dateStamp} onChange={setDateStamp} />
            </Field>

            {/* Los tres primeros son carretes de verdad —12, 24 y 36 eran los
                de la tienda, y aquí el largo es 30—; los dos últimos ya no lo
                son, y por eso van al final: un carrete de 100 disparos deja de
                obligar a elegir, que es la mitad de la gracia. Están porque en
                una boda o un viaje de una semana 30 se quedan cortos. El tope
                lo pone la base de datos, que acepta de 1 a 100. */}
            <Field label="Disparos por persona"
              hint={limit >= 50
                ? 'Un carrete largo: da para un viaje entero, pero se dispara sin pensárselo.'
                : 'Cada persona trae su propio carrete. Cuando se le acaba, deja de disparar.'}>
              <div className="grid grid-cols-5" style={{ gap: 6 }}>
                {[12, 24, 30, 50, 100].map((n) => (
                  <button type="button" key={n} onClick={() => setLimit(n)}
                    aria-pressed={limit === n}
                    style={{
                      fontFamily: MONO, fontSize: 14, padding: '12px 0', borderRadius: 4,
                      border: `1px solid ${limit === n ? C.yellow : C.line}`,
                      background: limit === n ? C.tintYellow : 'transparent',
                      color: limit === n ? C.yellowInk : C.muted,
                    }}>{n}</button>
                ))}
              </div>
            </Field>
          </div>

          {/* La cámara ya no es un ajuste: todos los carretes son libres y cada
              persona voltea entre trasera y frontal desde el visor. */}
          <div className="flex items-start mt-6" style={{ gap: 11, background: C.bg, border: `1px solid ${C.line}`, borderRadius: 5, padding: '13px 15px' }}>
            <SwitchCamera size={16} style={{ color: C.amber, flexShrink: 0, marginTop: 2 }} />
            <p style={{ fontSize: 12, color: C.muted, lineHeight: 1.55 }}>
              <span style={{ color: C.ink }}>Cámara libre.</span> En el visor se cambia entre trasera
              y frontal cuando quieras, disparo a disparo.
            </p>
          </div>

          <Btn onClick={() => onSubmit({
            name: name.trim(), description: description.trim(), revealAt, limit, film, allowIncomplete,
            requirePhotoToView, dateStamp, camera: 'libre',
            // Solo se sube si se ha elegido una nueva: la que ya estaba no se
            // vuelve a subir con cada guardado de la ficha.
            cover: cover?.blob ?? null, coverExt: cover?.ext ?? undefined,
          })} disabled={!valid || busy} className="w-full mt-5">
            {busy ? 'Guardando…' : isEdit ? 'Guardar ficha' : 'Cargar carrete'}
          </Btn>
        </div>
      </Card>

      {valid && !isEdit && (
        <p className="mt-5 text-center" style={{ fontSize: 12, color: C.muted, lineHeight: 1.6 }}>
          Se cierra y revela el {fmtDate(revealAt)}
        </p>
      )}

      {/* eliminar el carrete: solo desde la ficha, y solo quien lo creó */}
      {isEdit && onDelete && (
        <Card className="mt-6" accent={C.red} style={{ padding: 20 }}>
          <Rotulo icon={<Trash2 size={14} />} color={C.red}>Eliminar carrete</Rotulo>
          {confirmDelete ? (
            <>
              <p style={{ fontSize: 13, color: C.ink, lineHeight: 1.6 }}>
                Se van las {existing.total} fotos del bucket y las {existing.members.length}{' '}
                {existing.members.length === 1 ? 'persona' : 'personas'} del carrete se quedan fuera: al
                abrirlo verán un aviso de carrete eliminado. Esto no se puede deshacer.
              </p>
              <div className="flex mt-5" style={{ gap: 10 }}>
                <Btn variant="ghost" onClick={() => setConfirmDelete(false)} disabled={busy} className="flex-1">
                  Cancelar
                </Btn>
                <Btn variant="danger" onClick={onDelete} disabled={busy} className="flex-1">
                  {busy ? 'Eliminando…' : 'Sí, eliminar'}
                </Btn>
              </div>
            </>
          ) : (
            <>
              <p style={{ fontSize: 13, color: C.muted, lineHeight: 1.6 }}>
                Cierra el carrete para siempre. Nadie podrá entrar ni ver las fotos, ni siquiera tú.
              </p>
              <Btn variant="ghost" onClick={() => setConfirmDelete(true)} disabled={busy}
                className="w-full mt-5 flex items-center justify-center"
                style={{ gap: 8, color: C.red, borderColor: C.redSoft }}>
                <Trash2 size={15} /> Eliminar carrete
              </Btn>
            </>
          )}
        </Card>
      )}
    </div>
  );
}

/* ------------------------------- unirse ----------------------------- */
function JoinAlbum({ busy, onBack, onSubmit }: {
  busy: boolean;
  onBack: () => void;
  onSubmit: (code: string) => void | Promise<void>;
}) {
  const [code, setCode] = useState('');
  return (
    <div>
      <Header title="Unirme a un carrete" onBack={onBack} />
      <Card style={{ padding: 20 }}>
        <Field label="Código del carrete" hint="Seis caracteres. Te lo pasa quien creó el carrete.">
          <input style={{ ...inputStyle, fontSize: 26, letterSpacing: '0.32em', textAlign: 'center', padding: '18px 14px' }}
            value={code} maxLength={6} placeholder="XXXXXX" autoCapitalize="characters" autoComplete="off"
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
            onKeyDown={(e) => { if (e.key === 'Enter') onSubmit(code); }} />
        </Field>

        {/* Seis casillas que se van encendiendo. El campo ya lleva la cuenta,
            pero un contador "3/6" obliga a leerlo: esto se ve de reojo mientras
            se teclea, que es justo cuando hace falta. */}
        <div className="flex justify-center mt-4" style={{ gap: 7 }}>
          {Array.from({ length: 6 }).map((_, i) => (
            <span key={i} style={{
              width: 26, height: 4, borderRadius: 2,
              background: i < code.length ? C.yellow : C.line, transition: 'background .2s',
            }} />
          ))}
        </div>

        <Btn onClick={() => onSubmit(code)} disabled={code.length !== 6 || busy} className="w-full mt-6">
          {busy ? 'Buscando…' : 'Entrar'}
        </Btn>
      </Card>
    </div>
  );
}

/* --------------------------- carrete eliminado -----------------------
 *  Lo que ve quien intenta entrar en un carrete que ya no está. La ficha
 *  sobrevive solo para esto: sin ella la gente vería desaparecer un álbum sin
 *  saber por qué. De aquí no se pasa —ni fotos, ni disparos, ni ajustes—;
 *  el almacenamiento tampoco firmaría ya ninguna URL.
 * ------------------------------------------------------------------- */
function CarreteEliminado({ album, me, busy, onBack, onForget }: {
  album: Album;
  me: Identity;
  busy: boolean;
  onBack: () => void;
  onForget: () => void | Promise<void>;
}) {
  const soyElAutor = album.ownerUid === me.uid;
  return (
    <div>
      <Header title={album.name} onBack={onBack} />

      <Card accent={C.red}>
        <div style={{ background: C.card, padding: '7px 0' }}><Sprockets /></div>

        <div style={{ padding: '28px 22px' }}>
          <Trash2 size={30} style={{ color: C.red }} />
          <div className="mt-4" style={{ fontFamily: MONO, fontSize: 11, letterSpacing: '0.2em', color: C.red }}>
            CARRETE ELIMINADO
          </div>
          <h2 style={{ fontFamily: DISPLAY, fontSize: 26, marginTop: 12, letterSpacing: '-0.02em' }}>
            Aquí ya no hay nada
          </h2>
          <p className="mt-4" style={{ fontSize: 14, color: C.ink, lineHeight: 1.65, opacity: 0.9 }}>
            {soyElAutor ? 'Eliminaste este carrete' : `${album.ownerName} eliminó este carrete`}
            {album.deletedAt ? ` el ${fmtDate(album.deletedAt)}` : ''}. Las fotos ya no se pueden ver y
            no se puede volver a entrar, ni con el código.
          </p>

          <div className="flex items-center mt-5 flex-wrap" style={{ gap: 14, fontFamily: MONO, fontSize: 11, color: C.muted }}>
            <span>#{album.code}</span>
            <span>{album.members.length} {album.members.length === 1 ? 'persona' : 'personas'}</span>
            <span>{album.total} disparos perdidos</span>
          </div>

          <Btn variant="ghost" onClick={onForget} disabled={busy}
            className="w-full mt-7 flex items-center justify-center" style={{ gap: 8 }}>
            <X size={15} /> {busy ? 'Quitando…' : 'Quitar de mi lista'}
          </Btn>
          <Btn onClick={onBack} className="w-full mt-3">Volver a mis carretes</Btn>
        </div>

        <div style={{ background: C.card, padding: '7px 0' }}><Sprockets /></div>
      </Card>
    </div>
  );
}
