'use client';

/* --------------------- el panel de diagnóstico ----------------------- *
 *  TEMPORAL, igual que `diagnostics.ts`: es la pantalla donde se leen esos
 *  números, y se va con ellos.
 *
 *  Existe porque el caso de prueba se da EN UN MÓVIL, y en un móvil no hay
 *  consola: `console.log` no lo lee nadie. Así que lo que en un portátil
 *  sería una línea de log aquí tiene que ser una pantalla, con un botón de
 *  copiar para poder pegar el informe entero fuera.
 *
 *  Y arriba del todo va el VEREDICTO, no los datos: la pregunta del vídeo es
 *  "cuánto se está ampliando y quién lo está ampliando", y esas dos líneas
 *  responden las dos. El resto es la prueba.
 * --------------------------------------------------------------------- */

import React, { useState } from 'react';
import { MONO, VISOR } from '@/features/ui/theme';
import { framedFraction, longAspect, probeLenses, type CameraSnapshot, type LensProbe } from './diagnostics';

type Props = {
  /* Lo que decían la pista y el <video> al abrir el panel. Llega ya medido y
   * QUIETO: un informe que se mueve mientras se lee no se puede copiar ni
   * comparar con el vídeo de prueba. Se refresca con RELEER. */
  snap: CameraSnapshot;
  onReread: () => void;
  /** Lo que ha calculado el visor, tal cual, para poder contrastarlo. */
  frameAspect: number;
  shotAspect: number;
  win: { w: number; h: number };
  lienzo: { w: number; h: number };
  digital: number;
  zoomStep: number;
  hardwareZoom: number | null;
  orientation: string;
  onClose: () => void;
};

const pct = (v: number) => `${Math.round(v * 100)} %`;
const x = (v: number) => `${v.toFixed(2).replace('.', ',')}×`;
const n3 = (v: number) => v.toFixed(3).replace('.', ',');

/** Una fila del informe. La etiqueta corta a la izquierda para que los valores
 *  queden alineados y se lean en columna. */
function Fila({ k, v, alerta }: { k: string; v: string; alerta?: boolean }) {
  return (
    <div className="flex items-baseline" style={{ gap: 8, padding: '2px 0' }}>
      <span style={{ color: VISOR.muted, minWidth: 108, flexShrink: 0 }}>{k}</span>
      <span style={{ color: alerta ? VISOR.orange : VISOR.ink, wordBreak: 'break-all' }}>{v}</span>
    </div>
  );
}

function Titulo({ children }: { children: React.ReactNode }) {
  return (
    <div style={{
      color: VISOR.yellow, letterSpacing: '0.16em', fontSize: 9,
      marginTop: 16, marginBottom: 4, borderBottom: `1px solid ${VISOR.line}`, paddingBottom: 4,
    }}>{children}</div>
  );
}

export default function DiagnosticsPanel({
  snap, onReread, frameAspect, shotAspect, win, lienzo, digital, zoomStep, hardwareZoom, orientation, onClose,
}: Props) {
  const [lentes, setLentes] = useState<LensProbe[] | null>(null);
  const [probando, setProbando] = useState(false);
  const [copiado, setCopiado] = useState(false);

  const { facts, vw, vh } = snap;

  /* LA CUENTA QUE CONTESTA AL VÍDEO. Todo lo demás de esta pantalla está para
   * poder creerse estas tres líneas. */
  const marco = framedFraction({
    nativeAspect: facts?.nativeAspect ?? 0,
    deliveredW: vw, deliveredH: vh,
    winW: win.w, winH: win.h, frameW: lienzo.w, frameH: lienzo.h,
    digital,
  });
  /* El aumento aparente frente a la cámara del sistema a 1×, que enseña el
   * sensor entero. Se mide por el ANCHO porque es el eje por el que se nota en
   * el vídeo: lo que se sale del encuadre son los lados. */
  const aumento = marco.x > 0 ? 1 / marco.x : 0;

  const maxW = Number((facts?.capabilities.width as { max?: number } | undefined)?.max ?? 0);
  const maxH = Number((facts?.capabilities.height as { max?: number } | undefined)?.max ?? 0);
  const zcap = facts?.capabilities.zoom as { min?: number; max?: number; step?: number } | undefined;

  /* De dónde sale el recorte, dicho en una línea. Se mira el navegador antes
   * que el visor porque si el navegador ya recortó, arreglar el visor no
   * devuelve ese campo. */
  const culpable = !facts?.nativeAspect
    ? 'NO SE PUEDE SABER: la pista no expone getCapabilities (Safari)'
    : marco.browser.x < 0.97 && marco.viewfinder.x < 0.97
      ? 'LOS DOS: el navegador recorta al cumplir la forma pedida Y el marco recorta al encuadrar en la forma de la postura'
      : marco.browser.x < 0.97
        ? 'EL NAVEGADOR: entrega menos campo del que el sensor sabe dar'
        : marco.viewfinder.x < 0.97
          ? 'EL MARCO: el fotograma que llega no tiene la forma de la postura y la foto es un recorte suyo (campo perdido, no aumento: el visor ya no amplía)'
          : 'NADIE: dentro del marco está el campo completo del sensor';

  const informe = () => [
    `REELUS — diagnóstico de campo de visión`,
    `postura=${orientation} paso=${zoomStep}× zoomPista=${hardwareZoom ?? 'no'} zoomRecorte=${n3(digital)}`,
    ``,
    `AUMENTO APARENTE vs sensor completo: ${x(aumento)}`,
    `dentro del marco: ancho ${pct(marco.x)} · alto ${pct(marco.y)}`,
    `  recorte del navegador: ancho ${pct(marco.browser.x)} · alto ${pct(marco.browser.y)}`,
    `  recorte del visor:     ancho ${pct(marco.viewfinder.x)} · alto ${pct(marco.viewfinder.y)}`,
    `culpable: ${culpable}`,
    ``,
    `PISTA label=${facts?.label ?? '—'}`,
    `resizeMode=${facts?.resizeMode ?? '—'}`,
    `settings=${JSON.stringify(facts?.settings ?? {})}`,
    `capabilities=${JSON.stringify(facts?.capabilities ?? {})}`,
    `constraints=${JSON.stringify(facts?.constraints ?? {})}`,
    ``,
    `VIDEO videoWidth=${vw} videoHeight=${vh} clientWidth=${snap.cw} clientHeight=${snap.ch}`,
    `streamRatio=${n3(vh ? vw / vh : 0)} frameAspect=${n3(frameAspect)} shotAspect=${n3(shotAspect)}`,
    `win=${win.w}×${win.h} lienzo=${lienzo.w}×${lienzo.h}`,
    ``,
    `OBJETIVOS`,
    ...(lentes ?? [{ label: '(sin censar)' } as LensProbe]).map((l) =>
      `  ${l.label} ${l.maxW}×${l.maxH} forma=${n3(longAspect(l.maxW, l.maxH))}` +
      `${l.zoom ? ` zoom=${l.zoom.min}–${l.zoom.max}` : ''}${l.error ? ` ERROR=${l.error}` : ''}`),
  ].join('\n');

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(informe());
      setCopiado(true);
      setTimeout(() => setCopiado(false), 1600);
    } catch { /* sin portapapeles: queda leerlo de la pantalla */ }
  };

  const censar = async () => {
    setProbando(true);
    try { setLentes(await probeLenses()); } catch { setLentes([]); }
    setProbando(false);
  };

  const boton = {
    fontFamily: MONO, fontSize: 10, letterSpacing: '0.12em', padding: '9px 12px',
    borderRadius: 6, border: `1px solid ${VISOR.line}`, background: 'rgba(237,226,206,0.06)',
    color: VISOR.ink,
  } as const;

  return (
    <div className="fixed inset-0" style={{
      zIndex: 70, background: 'rgba(8,6,5,0.97)', overflowY: 'auto',
      fontFamily: MONO, fontSize: 10.5, lineHeight: 1.5, color: VISOR.ink,
      padding: 14,
      paddingTop: 'calc(env(safe-area-inset-top) + 14px)',
      paddingBottom: 'calc(env(safe-area-inset-bottom) + 14px)',
    }}>
      <div className="flex items-center justify-between" style={{ gap: 8, marginBottom: 10 }}>
        <span style={{ color: VISOR.yellow, letterSpacing: '0.18em', fontSize: 10 }}>DIAGNÓSTICO · CAMPO</span>
        <div className="flex" style={{ gap: 6 }}>
          <button type="button" onClick={onReread} style={boton}>RELEER</button>
          <button type="button" onClick={copiar} style={boton}>{copiado ? 'COPIADO' : 'COPIAR'}</button>
          <button type="button" onClick={onClose} style={{ ...boton, color: VISOR.orange }}>CERRAR</button>
        </div>
      </div>

      {/* EL VEREDICTO. Un número grande y una frase: cuánto se amplía y quién
          lo amplía. Si aquí pone 1,00× el problema no está en esta pantalla. */}
      <div style={{ border: `1px solid ${VISOR.line}`, borderRadius: 8, padding: 12, background: 'rgba(237,226,206,0.04)' }}>
        <div style={{ color: VISOR.muted, fontSize: 9, letterSpacing: '0.14em' }}>AUMENTO APARENTE vs 1× DEL SENSOR</div>
        <div style={{ fontSize: 30, fontWeight: 700, color: aumento > 1.05 ? VISOR.orange : VISOR.ink, lineHeight: 1.2 }}>
          {x(aumento)}
        </div>
        <div style={{ color: VISOR.muted, marginTop: 2 }}>
          dentro del marco: ancho {pct(marco.x)} · alto {pct(marco.y)}
        </div>
        <div style={{ marginTop: 8, color: VISOR.ink }}>{culpable}</div>
      </div>

      <Titulo>DE DÓNDE SALE EL RECORTE</Titulo>
      <Fila k="navegador" v={`ancho ${pct(marco.browser.x)} · alto ${pct(marco.browser.y)}`} alerta={marco.browser.x < 0.97} />
      <Fila k="visor" v={`ancho ${pct(marco.viewfinder.x)} · alto ${pct(marco.viewfinder.y)}`} alerta={marco.viewfinder.x < 0.97} />
      <Fila k="zoom recorte" v={x(digital)} alerta={digital > 1.001} />
      <Fila k="zoom pista" v={hardwareZoom == null ? 'no lo expone' : String(hardwareZoom)} />
      <Fila k="paso" v={`${zoomStep}×`} />

      <Titulo>LA PISTA</Titulo>
      <Fila k="label" v={facts?.label ?? '—'} />
      <Fila k="resizeMode" v={facts?.resizeMode ?? '—'} alerta={facts?.resizeMode === 'crop-and-scale'} />
      <Fila k="entrega" v={`${Number(facts?.settings.width ?? 0)}×${Number(facts?.settings.height ?? 0)} · forma ${n3(longAspect(vw, vh))}`} />
      <Fila k="sabe dar" v={maxW ? `${maxW}×${maxH} · forma ${n3(facts?.nativeAspect ?? 0)}` : 'no lo expone'}
        alerta={!!facts?.nativeAspect && Math.abs(facts.nativeAspect - longAspect(vw, vh)) > 0.01} />
      <Fila k="facingMode" v={String(facts?.settings.facingMode ?? '—')} />
      <Fila k="zoom caps" v={zcap ? `${zcap.min}–${zcap.max} paso ${zcap.step ?? '—'}` : 'no lo expone'} />
      <Fila k="pedido" v={JSON.stringify(facts?.constraints ?? {})} />

      <Titulo>EL VISOR</Titulo>
      <Fila k="video" v={`${vw}×${vh} → ${snap.cw}×${snap.ch} css`} />
      <Fila k="streamRatio" v={n3(vh ? vw / vh : 0)} />
      <Fila k="frameAspect" v={n3(frameAspect)} />
      <Fila k="shotAspect" v={n3(shotAspect)} alerta={Math.abs(shotAspect - frameAspect) > 0.01} />
      <Fila k="ventana" v={`${win.w}×${win.h}`} />
      <Fila k="lienzo" v={`${lienzo.w}×${lienzo.h}`} />
      <Fila k="postura" v={orientation} />

      <Titulo>LOS OBJETIVOS DEL TERMINAL</Titulo>
      <p style={{ color: VISOR.muted, marginBottom: 8 }}>
        Abre una a una todas las cámaras para ver cuál es cuál. Con el visor vivo hay terminales
        que no dejan: entonces sale el error al lado de cada una.
      </p>
      <button type="button" onClick={censar} disabled={probando} style={{ ...boton, opacity: probando ? 0.5 : 1 }}>
        {probando ? 'CENSANDO…' : 'CENSAR OBJETIVOS'}
      </button>
      {lentes?.map((l) => (
        <div key={l.deviceId} style={{ marginTop: 8, paddingTop: 6, borderTop: `1px solid ${VISOR.line}` }}>
          <div style={{ color: VISOR.ink }}>{l.label}</div>
          <div style={{ color: l.error ? VISOR.red : VISOR.muted }}>
            {l.error
              ? `no se ha podido abrir: ${l.error}`
              : `${l.maxW}×${l.maxH} · forma ${n3(longAspect(l.maxW, l.maxH))}` +
                `${l.zoom ? ` · zoom ${l.zoom.min}–${l.zoom.max}` : ' · sin zoom'}` +
                `${l.deviceId === String(facts?.settings.deviceId ?? '').slice(0, 8) ? '  ← LA QUE ESTÁ ABIERTA' : ''}`}
          </div>
        </div>
      ))}
      {lentes?.length === 0 && <div style={{ color: VISOR.muted, marginTop: 8 }}>El navegador no ha listado ninguna cámara.</div>}
    </div>
  );
}
