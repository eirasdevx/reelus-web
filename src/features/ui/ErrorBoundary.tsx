'use client';

/* -------------------------- red bajo el trapecio ---------------------- *
 *  Un error al renderizar deja React sin árbol y la aplicación entera en
 *  blanco: sin menú, sin botón de volver y sin forma de recuperar lo que se
 *  estaba haciendo. Las pantallas que más pueden romperse —la cámara y la mesa
 *  de luz, que tocan APIs del dispositivo— van envueltas en esto, y la
 *  aplicación entera también, por si acaso.
 *
 *  NO SE TRAGA EL ERROR: se registra en el diario técnico y se enseña qué ha
 *  pasado. Lo que se evita es que una pantalla rota se lleve por delante las
 *  demás.
 * --------------------------------------------------------------------- */

import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { C, DISPLAY, MONO } from './theme';
import { logEvent } from '@/services/observability/log';

type Props = {
  children: React.ReactNode;
  /** Qué pantalla es, para el diario. Nunca datos de la persona. */
  scope: string;
  /** Texto del botón de salida. Sin él solo se ofrece reintentar. */
  backLabel?: string;
  onBack?: () => void;
};

type State = { error: Error | null };

export default class ErrorBoundary extends React.Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error): void {
    logEvent('render_crash', { scope: this.props.scope, name: error.name, mensaje: error.message });
    console.error(`[reelus] fallo al pintar ${this.props.scope}:`, error);
  }

  /** Volver a intentarlo con la misma pantalla: muchos fallos son de una vez. */
  private retry = () => this.setState({ error: null });

  private leave = () => {
    this.setState({ error: null });
    this.props.onBack?.();
  };

  render() {
    if (!this.state.error) return this.props.children;

    return (
      <div role="alert" style={{
        background: C.panel, border: `1px solid ${C.line}`, borderLeft: `3px solid ${C.red}`,
        borderRadius: 6, padding: 24,
      }}>
        <AlertTriangle size={28} style={{ color: C.red }} />
        <div className="mt-4" style={{ fontFamily: MONO, fontSize: 11, letterSpacing: '0.2em', color: C.red }}>
          HA OCURRIDO UN ERROR
        </div>
        <h2 style={{ fontFamily: DISPLAY, fontSize: 22, marginTop: 12 }}>Esta pantalla se ha atascado</h2>
        <p className="mt-3" style={{ fontSize: 14, color: C.muted, lineHeight: 1.65 }}>
          El resto de la aplicación sigue funcionando y tus carretes están a salvo. Si acabas de
          disparar, la fotografía está guardada en el dispositivo y se subirá igual.
        </p>
        <p className="mt-3" style={{ fontFamily: MONO, fontSize: 11, color: C.muted, lineHeight: 1.6, wordBreak: 'break-word' }}>
          {this.state.error.message}
        </p>
        <div className="flex mt-6" style={{ gap: 10 }}>
          <button type="button" onClick={this.retry} className="flex-1 active:scale-95"
            style={{
              fontFamily: DISPLAY, fontSize: 13, letterSpacing: '0.06em', textTransform: 'uppercase',
              borderRadius: 4, padding: '13px 20px', background: 'transparent',
              color: C.ink, border: `1px solid ${C.line}`,
            }}>
            Reintentar
          </button>
          {this.props.onBack && (
            <button type="button" onClick={this.leave} className="flex-1 active:scale-95"
              style={{
                fontFamily: DISPLAY, fontSize: 13, letterSpacing: '0.06em', textTransform: 'uppercase',
                borderRadius: 4, padding: '13px 20px', background: C.yellow,
                color: C.onYellow, border: `1px solid ${C.yellow}`,
              }}>
              {this.props.backLabel ?? 'Volver'}
            </button>
          )}
        </div>
      </div>
    );
  }
}
