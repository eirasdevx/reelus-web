'use client';

/* --------------------------- primitivas de UI ------------------------ *
 *  Los ladrillos que usan todas las pantallas. Viven aparte para que las
 *  vistas pesadas (cámara, mesa de luz) se puedan cargar bajo demanda sin
 *  arrastrar media aplicación con ellas.
 * --------------------------------------------------------------------- */

import React, { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { AlertTriangle, ChevronLeft, Eye, EyeOff } from 'lucide-react';
import { C, DISPLAY, MONO } from './theme';

export const pad = (n: number | string): string => String(n).padStart(2, '0');

/* La cinta perforada. Era una fila de catorce <div> y ahora es un degradado
 * repetido en CSS (`.kx-tape`): sale en la home, en el muestrario, en los
 * créditos y dos veces por carrete, y con el ancho variable de un móvil las
 * perforaciones fijas se estiraban hasta parecer rayas. */
export const Sprockets = () => <div className="kx-tape" aria-hidden />;

/** La banda amarilla y roja del frontal. Marca de la casa, y nada más. */
export const Banda = ({ style }: { style?: CSSProperties }) => (
  <div className="kx-band" aria-hidden style={style} />
);

export function Btn({ children, onClick, variant = 'solid', disabled, className = '', style = {}, ...rest }: {
  children: ReactNode; onClick?: () => void; variant?: 'solid' | 'ghost' | 'danger';
  disabled?: boolean; className?: string; style?: CSSProperties;
} & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'style' | 'onClick' | 'className'>) {
  const base: CSSProperties = {
    fontFamily: DISPLAY, letterSpacing: '0.06em', textTransform: 'uppercase', fontSize: 13,
    borderRadius: 5, padding: '14px 20px', transition: 'transform .1s, opacity .15s, box-shadow .18s, background .15s',
    opacity: disabled ? 0.4 : 1, cursor: disabled ? 'not-allowed' : 'pointer',
    /* Sin relieve cuando está apagado: un botón deshabilitado que sobresale
     * sigue pidiendo que lo pulses. */
    boxShadow: disabled ? 'none' : C.shadow,
  };
  const variants: Record<string, CSSProperties> = {
    solid: { background: C.yellow, color: C.onYellow, border: `1px solid ${C.yellow}` },
    ghost: { background: C.panel, color: C.ink, border: `1px solid ${C.line}` },
    /* El rojo de aquí es el de "esto no se deshace", no el de la banda. */
    danger: { background: C.red, color: '#FFFFFF', border: `1px solid ${C.red}` },
  };
  return (
    <button type="button" onClick={disabled ? undefined : onClick} disabled={disabled} className={`active:scale-95 ${className}`}
      style={{ ...base, ...variants[variant], ...style }} {...rest}>
      {children}
    </button>
  );
}

/* --------------------------- bloques de página ----------------------- *
 *  Panel, rótulo y distintivo. Los tres se escribían a mano en cada pantalla
 *  —el mismo borde, el mismo radio, el mismo mono diminuto en versalitas— y
 *  cada copia se desviaba un poco de las demás.
 * --------------------------------------------------------------------- */

export function Card({ children, className = '', style = {}, accent }: {
  children: ReactNode; className?: string; style?: CSSProperties;
  /** Filo de color a la izquierda: el estado del carrete, el peligro de borrar. */
  accent?: string;
}) {
  return (
    <div className={className} style={{
      background: C.panel, border: `1px solid ${C.line}`,
      borderLeft: accent ? `3px solid ${accent}` : undefined,
      borderRadius: 8, boxShadow: C.shadow, overflow: 'hidden', ...style,
    }}>{children}</div>
  );
}

/** Rótulo de sección: icono, versalitas monoespaciadas y la banda al lado. */
export function Rotulo({ icon, children, color = C.amber }: {
  icon?: ReactNode; children: ReactNode; color?: string;
}) {
  return (
    <div className="flex items-center mb-4" style={{ gap: 9 }}>
      {icon && <span className="flex shrink-0" style={{ color }}>{icon}</span>}
      <span style={{ fontFamily: MONO, fontSize: 11, letterSpacing: '0.16em', color, textTransform: 'uppercase' }}>
        {children}
      </span>
      <div className="flex-1 kx-band" aria-hidden style={{ height: 2, opacity: 0.5, minWidth: 12 }} />
    </div>
  );
}

export function Badge({ children, bg, fg }: { children: ReactNode; bg: string; fg: string }) {
  return (
    <span style={{
      fontFamily: MONO, fontSize: 10, letterSpacing: '0.1em', padding: '5px 9px',
      borderRadius: 3, flexShrink: 0, background: bg, color: fg, whiteSpace: 'nowrap',
    }}>{children}</span>
  );
}

/**
 * Cuántos disparos te quedan, en barra.
 *
 * "12/30" obliga a dividir mentalmente; la barra se entiende de un vistazo, que
 * es justo lo que se mira al decidir si entrar a disparar. Se pone roja al
 * llegar al final porque ahí ya no queda carrete.
 */
export function Barra({ value, max }: { value: number; max: number }) {
  const done = max > 0 ? Math.min(1, value / max) : 0;
  const gastado = value >= max;
  return (
    <div style={{ height: 5, borderRadius: 3, background: C.tintMuted, overflow: 'hidden' }}
      role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={max}
      aria-label={`${value} de ${max} disparos`}>
      <div style={{
        width: `${done * 100}%`, height: '100%', borderRadius: 3,
        background: gastado ? C.red : C.yellow, transition: 'width .3s ease, background .2s',
      }} />
    </div>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span style={{ fontFamily: MONO, fontSize: 11, letterSpacing: '0.14em', color: C.muted, textTransform: 'uppercase' }}>
        {label}
      </span>
      <div className="mt-2">{children}</div>
      {hint && <p className="mt-2" style={{ fontSize: 12, color: C.muted, lineHeight: 1.5 }}>{hint}</p>}
    </label>
  );
}

/* 16 px y no 15: por debajo de ese tamaño, Safari en iOS hace zoom automático
 * al enfocar el campo y deja la pantalla descuadrada, con la mitad del
 * formulario fuera de cuadro y sin forma evidente de volver. */
export const inputStyle: CSSProperties = {
  width: '100%', background: C.bg, border: `1px solid ${C.line}`, borderRadius: 4,
  padding: '12px 14px', color: C.ink, fontSize: 16, outline: 'none', fontFamily: MONO,
};

export function Toggle({ checked, onChange, title, hint }: {
  checked: boolean; onChange: (next: boolean) => void; title: string; hint: string;
}) {
  return (
    <button type="button" onClick={() => onChange(!checked)} role="switch" aria-checked={checked}
      className="w-full flex items-start text-left active:scale-98"
      style={{
        gap: 14, padding: 14, borderRadius: 5, background: C.bg,
        border: `1px solid ${checked ? C.line : C.amber}`, transition: 'border-color .2s',
      }}>
      <div className="flex-1 min-w-0">
        <div style={{ fontSize: 14, color: C.ink }}>{title}</div>
        <p className="mt-1" style={{ fontSize: 12, color: C.muted, lineHeight: 1.5 }}>{hint}</p>
      </div>
      <div className="shrink-0" style={{
        width: 44, height: 26, borderRadius: 13, marginTop: 2,
        background: checked ? C.yellow : C.line, transition: 'background .2s', position: 'relative',
      }}>
        <div style={{
          position: 'absolute', top: 3, left: checked ? 21 : 3, width: 20, height: 20, borderRadius: '50%',
          background: checked ? C.onYellow : C.muted, transition: 'left .2s',
        }} />
      </div>
    </button>
  );
}

const AVATAR_HUES = [38, 8, 190, 320, 96, 268, 20, 160];
export const hueFor = (uid: string): number => {
  let h = 0;
  for (let i = 0; i < uid.length; i++) h = (h * 31 + uid.charCodeAt(i)) >>> 0;
  return AVATAR_HUES[h % AVATAR_HUES.length];
};
export const initials = (name: string): string =>
  name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

export function Avatar({ uid, name, size = 30, dim }: { uid: string; name: string; size?: number; dim?: boolean }) {
  const hue = hueFor(uid);
  return (
    <div className="flex items-center justify-center shrink-0"
      style={{
        width: size, height: size, borderRadius: '50%',
        background: `hsl(${hue} var(--c-avatar-bg))`, border: `1px solid hsl(${hue} var(--c-avatar-line))`,
        color: `hsl(${hue} var(--c-avatar-ink))`, fontFamily: MONO, fontSize: size * 0.36,
        opacity: dim ? 0.45 : 1,
      }} title={name}>
      {initials(name)}
    </div>
  );
}

export function timeLeft(target: number): { d: number; h: number; m: number; s: number } | null {
  const ms = target - Date.now();
  if (ms <= 0) return null;
  return {
    d: Math.floor(ms / 86400000),
    h: Math.floor((ms % 86400000) / 3600000),
    m: Math.floor((ms % 3600000) / 60000),
    s: Math.floor((ms % 60000) / 1000),
  };
}

/**
 * La cuenta atrás lleva su PROPIO intervalo.
 *
 * Antes el segundero vivía en la pantalla del carrete, así que cada tic volvía
 * a renderizar la ficha entera, la lista de miembros y las treinta casillas de
 * la tira: sesenta repintados completos por minuto con la pantalla quieta. Aquí
 * el tic solo repinta estos cuatro números.
 */
export function Countdown({ target, big }: { target: number; big?: boolean }) {
  const [t, setT] = useState(() => timeLeft(target));
  useEffect(() => {
    const id = setInterval(() => setT(timeLeft(target)), 1000);
    return () => clearInterval(id);
  }, [target]);
  if (!t) return null;
  const parts: [number | string, string][] = [[t.d, 'días'], [pad(t.h), 'hrs'], [pad(t.m), 'min'], [pad(t.s), 'seg']];
  return (
    <div className="flex" style={{ gap: big ? 18 : 12 }}>
      {parts.map(([v, l]) => (
        <div key={l} className="text-center">
          <div style={{ fontFamily: MONO, fontSize: big ? 34 : 18, color: C.orange, lineHeight: 1, fontWeight: 700 }}>{v}</div>
          <div style={{ fontFamily: MONO, fontSize: 9, letterSpacing: '0.18em', color: C.muted, marginTop: 5 }}>{l.toUpperCase()}</div>
        </div>
      ))}
    </div>
  );
}

/* La flecha de volver era un icono suelto de 22 px sobre el fondo: en un móvil
 * costaba acertarle y no se leía como un botón. Ahora es una tecla cuadrada con
 * su borde, del mismo tamaño que los mandos de la derecha. */
export function Header({ title, onBack, right }: { title: string; onBack?: () => void; right?: ReactNode }) {
  return (
    <div className="mb-6">
      <div className="flex items-center justify-between" style={{ gap: 12 }}>
        <div className="flex items-center min-w-0" style={{ gap: 11 }}>
          {onBack && (
            <button type="button" onClick={onBack} aria-label="Volver"
              className="active:scale-90 shrink-0 flex items-center justify-center"
              style={{
                color: C.ink, width: 36, height: 36, borderRadius: 5,
                border: `1px solid ${C.line}`, background: C.panel, boxShadow: C.shadow,
              }}>
              <ChevronLeft size={19} />
            </button>
          )}
          <h1 className="truncate" style={{ fontFamily: DISPLAY, fontSize: 21, color: C.ink, letterSpacing: '-0.01em' }}>{title}</h1>
        </div>
        {right}
      </div>
      <Banda style={{ marginTop: 14 }} />
    </div>
  );
}

export function Aviso({ children }: { children: ReactNode }) {
  return (
    <div role="alert" className="flex items-start mt-5" style={{
      gap: 10, background: C.tintRed, border: `1px solid ${C.red}`,
      borderRadius: 4, padding: '12px 14px',
    }}>
      <AlertTriangle size={15} style={{ color: C.red, flexShrink: 0, marginTop: 2 }} />
      <p style={{ fontSize: 13, color: C.ink, lineHeight: 1.55 }}>{children}</p>
    </div>
  );
}

export function PasswordField({ value, onChange, onEnter, autoComplete, placeholder }: {
  value: string; onChange: (v: string) => void; onEnter?: () => void;
  autoComplete?: string; placeholder?: string;
}) {
  const [reveal, setReveal] = useState(false);
  return (
    <div style={{ position: 'relative' }}>
      <input type={reveal ? 'text' : 'password'} style={{ ...inputStyle, paddingRight: 44 }}
        value={value} autoComplete={autoComplete} placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') onEnter?.(); }} />
      <button type="button" onClick={() => setReveal((r) => !r)}
        aria-label={reveal ? 'Ocultar contraseña' : 'Mostrar contraseña'}
        className="flex items-center justify-center"
        style={{ position: 'absolute', right: 2, top: 0, bottom: 0, width: 40, color: C.muted }}>
        {reveal ? <EyeOff size={16} /> : <Eye size={16} />}
      </button>
    </div>
  );
}

/* --------------------------- fechas y listas ------------------------ */

export const fmtDate = (ts: number): string =>
  new Date(ts).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export const toLocalInput = (ts: number): string => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export const listNames = (arr: { name: string }[]): string => {
  const n = arr.map((m) => m.name);
  if (n.length === 0) return '';
  if (n.length === 1) return n[0];
  return `${n.slice(0, -1).join(', ')} y ${n[n.length - 1]}`;
};
