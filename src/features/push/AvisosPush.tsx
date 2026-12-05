'use client';

/* --------------------- el aviso de revelado, en pantalla ---------------- *
 *  Dos sitios y un solo estado:
 *
 *    · `OfertaAvisos` vive DENTRO de un carrete sin revelar. Es donde se pide
 *      el permiso, y no en el arranque de la app, porque el navegador solo
 *      pregunta UNA VEZ EN LA VIDA: quien dice que no se queda sin avisos para
 *      siempre y recuperarlos exige ir a los ajustes del navegador a mano.
 *      Dentro de un carrete que aún no se ha revelado la pregunta se explica
 *      sola —"te aviso cuando se revele"— y por eso se responde que sí.
 *    · `AjusteAvisos` vive en Ajustes y es el interruptor de siempre: se puede
 *      apagar y volver a encender cuando se quiera.
 *
 *  Lo que decide QUÉ enseñar está en `push-support.ts`, que es puro y tiene
 *  tests; lo que toca el navegador y la base, en `subscribe.ts`.
 * ----------------------------------------------------------------------- */

import React, { useCallback, useEffect, useState } from 'react';
import { Bell, BellOff, Share, SquarePlus } from 'lucide-react';
import { C, MONO } from '@/features/ui/theme';
import { Btn, Card, Rotulo, Toggle } from '@/features/ui/primitives';
import { activarAvisos, desactivarAvisos, estadoPush, type EstadoPush } from './subscribe';

/** Quien ha dicho "ahora no" no vuelve a ver la oferta en ningún carrete. */
const CLAVE_DESCARTE = 'dc:push-oferta';

function descartada(): boolean {
  try { return localStorage.getItem(CLAVE_DESCARTE) === 'no'; } catch { return false; }
}

function descartar(): void {
  try { localStorage.setItem(CLAVE_DESCARTE, 'no'); } catch { /* modo privado: al menos vale para esta sesión */ }
}

/**
 * El estado de los avisos en este dispositivo, medido al montar.
 *
 * `null` mientras se mide: son varias consultas asíncronas al navegador, y
 * pintar "desactivado" durante ese rato haría parpadear el interruptor de
 * ajustes cada vez que se entra.
 */
function usePush() {
  const [estado, setEstado] = useState<EstadoPush | null>(null);
  const [trabajando, setTrabajando] = useState(false);

  /** Vuelve a medir después de activar o desactivar: el interruptor lo refleja. */
  const medir = useCallback(async () => { setEstado(await estadoPush()); }, []);

  useEffect(() => {
    let vivo = true;
    void estadoPush().then((next) => { if (vivo) setEstado(next); });
    return () => { vivo = false; };
  }, []);

  return { estado, trabajando, setTrabajando, medir };
}

/* ------------------------- dentro de un carrete ------------------------- */

/**
 * La oferta. Quien la pinta decide dónde: hoy solo en un carrete SIN REVELAR,
 * porque una vez revelado no hay nada que avisar y sería pedir un permiso —el
 * único que se puede pedir— a cambio de nada.
 *
 * No se enseña a quien ya dijo que no al navegador ('denegado'): ofrecerlo otra
 * vez no serviría de nada, porque el diálogo ya no vuelve a salir. Ese caso se
 * explica en Ajustes, que es donde alguien va a buscarlo.
 */
export function OfertaAvisos({ notify }: { notify: (msg: string) => void }) {
  const { estado, trabajando, setTrabajando, medir } = usePush();
  const [oculta, setOculta] = useState(descartada);

  async function activar() {
    setTrabajando(true);
    try {
      const resultado = await activarAvisos();
      await medir();
      if (resultado === 'activado') notify('Listo: te avisamos en cuanto se revele.');
      else if (resultado === 'denegado') notify('Sin permiso no hay avisos. Se cambia en los ajustes del navegador.');
      else notify('No se han podido activar los avisos en este dispositivo.');
    } finally { setTrabajando(false); }
  }

  function ahoraNo() {
    descartar();
    setOculta(true);
  }

  if (oculta || !estado) return null;
  if (estado.accion !== 'ofrecer' && estado.accion !== 'instalar-ios') return null;

  return (
    <Card className="mt-4" style={{ padding: 20 }} accent={C.amber}>
      <Rotulo icon={<Bell size={14} />}>Cuando se revele</Rotulo>

      {estado.accion === 'instalar-ios' ? (
        <>
          <p style={{ fontSize: 14, color: C.ink, lineHeight: 1.65, opacity: 0.9 }}>
            En el iPhone y el iPad los avisos solo llegan a las webs añadidas a la pantalla de
            inicio. Es cosa de Safari y no hay forma de saltárselo.
          </p>
          <div className="flex flex-col mt-4" style={{ gap: 9 }}>
            {([
              [Share, 'Toca Compartir en la barra de Safari'],
              [SquarePlus, 'Elige «Añadir a pantalla de inicio»'],
              [Bell, 'Abre ReelUs desde el icono nuevo y vuelve aquí'],
            ] as const).map(([Icono, texto]) => (
              <div key={texto} className="flex items-center" style={{ gap: 10, fontFamily: MONO, fontSize: 11, color: C.muted }}>
                <Icono size={13} style={{ flexShrink: 0 }} />
                {texto}
              </div>
            ))}
          </div>
        </>
      ) : (
        <p style={{ fontSize: 14, color: C.ink, lineHeight: 1.65, opacity: 0.9 }}>
          Nadie tiene por qué estar mirando el reloj. Si quieres, te mandamos un aviso al teléfono
          en el momento en que este carrete se revele: es el único que envía la app.
        </p>
      )}

      <div className="flex mt-5" style={{ gap: 10 }}>
        <Btn variant="ghost" onClick={ahoraNo} disabled={trabajando} className="flex-1">
          Ahora no
        </Btn>
        {estado.accion === 'ofrecer' && (
          <Btn onClick={activar} disabled={trabajando} className="flex-1">
            {trabajando ? 'Activando…' : 'Avísame'}
          </Btn>
        )}
      </div>
    </Card>
  );
}

/* ------------------------------- en ajustes ----------------------------- */

/**
 * El interruptor. Se pinta siempre que la app tenga los avisos configurados,
 * tanto si se pueden activar aquí como si no: quien viene a Ajustes a buscarlo
 * y no encuentra nada se queda sin saber si es que la app no los manda o si es
 * cosa de su teléfono.
 */
export function AjusteAvisos({ notify }: { notify: (msg: string) => void }) {
  const { estado, trabajando, setTrabajando, medir } = usePush();

  async function cambiar(encender: boolean) {
    setTrabajando(true);
    try {
      if (!encender) {
        await desactivarAvisos();
        await medir();
        notify('Avisos desactivados en este dispositivo.');
        return;
      }
      const resultado = await activarAvisos();
      await medir();
      if (resultado === 'activado') notify('Avisos activados en este dispositivo.');
      else if (resultado === 'denegado') notify('El navegador no ha dado permiso.');
      else notify('No se han podido activar los avisos en este dispositivo.');
    } finally { setTrabajando(false); }
  }

  // Sin clave VAPID esta app no manda avisos: no hay ajuste que enseñar.
  if (!estado || !estado.configurado) return null;

  const { entorno, accion } = estado;

  return (
    <Card style={{ padding: 20, marginBottom: 14 }}>
      <Rotulo icon={entorno.yaSuscrito ? <Bell size={14} /> : <BellOff size={14} />}>Avisos</Rotulo>

      {accion === 'instalar-ios' ? (
        <p style={{ fontSize: 13, color: C.muted, lineHeight: 1.6 }}>
          Safari solo entrega avisos a las webs añadidas a la pantalla de inicio. Añade ReelUs
          desde Compartir → «Añadir a pantalla de inicio», ábrela desde ese icono y aquí aparecerá
          el interruptor.
        </p>
      ) : accion === 'denegado' ? (
        <p style={{ fontSize: 13, color: C.muted, lineHeight: 1.6 }}>
          Bloqueaste las notificaciones para esta web, y el navegador ya no vuelve a preguntar. Se
          reactiva desde sus ajustes de sitio, en el candado de la barra de direcciones.
        </p>
      ) : !entorno.soportaPush ? (
        <p style={{ fontSize: 13, color: C.muted, lineHeight: 1.6 }}>
          Este navegador no admite avisos. Desde otro dispositivo sí puedes activarlos: van por
          dispositivo, no por cuenta.
        </p>
      ) : (
        <>
          <Toggle checked={entorno.yaSuscrito} onChange={(next) => { if (!trabajando) void cambiar(next); }}
            title="Avisarme al revelar un carrete"
            hint="El único aviso que manda la app. Nada de disparos ajenos ni de gente que se suma." />
          <p className="mt-4" style={{ fontSize: 12, color: C.muted, lineHeight: 1.6 }}>
            Vale solo para este dispositivo y este navegador: si entras desde otro, hay que
            activarlo también allí.
          </p>
        </>
      )}
    </Card>
  );
}
