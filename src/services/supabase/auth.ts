import { supabase } from './client';
import { clearSignedCache } from './signed-url';

export type Account = { uid: string; email: string | null };

/* El proyecto tiene la confirmación por correo activada (mailer_autoconfirm=false),
 * así que registrarse no abre sesión: el enlace del correo vuelve a la app con
 * ?code=... y el cliente de navegador (flowType pkce + detectSessionInUrl) lo
 * canjea solo al cargar. Por eso no hace falta ninguna ruta de callback. */

const MENSAJES: Record<string, string> = {
  invalid_credentials: 'Correo o contraseña incorrectos.',
  email_not_confirmed: 'Aún no has confirmado tu correo. Busca el mensaje en tu bandeja.',
  user_already_exists: 'Ya hay una cuenta con ese correo.',
  email_exists: 'Ya hay una cuenta con ese correo.',
  weak_password: 'Esa contraseña es demasiado débil. Usa al menos 8 caracteres.',
  over_email_send_rate_limit: 'Demasiados correos seguidos. Espera un minuto y vuelve a probar.',
  over_request_rate_limit: 'Demasiados intentos. Espera un minuto y vuelve a probar.',
  signup_disabled: 'El registro está cerrado en este momento.',
  validation_failed: 'Revisa el correo y la contraseña.',
  same_password: 'La contraseña nueva es igual que la anterior.',
  reauthentication_needed: 'Vuelve a introducir tu contraseña actual para confirmar el cambio.',
  session_expired: 'El enlace ha caducado. Pide otro correo de recuperación.',
  session_not_found: 'El enlace ya no vale. Pide otro correo de recuperación.',
  flow_state_not_found: 'El enlace ha caducado o ya se usó. Pide otro correo de recuperación.',
  flow_state_expired: 'El enlace ha caducado. Pide otro correo de recuperación.',
};

function traducir(error: { name?: string; code?: string; message: string }): Error {
  // Sin red —o con el proyecto de Supabase pausado— auth-js reintenta y acaba
  // devolviendo esto. El mensaje crudo ('Failed to fetch') no dice nada.
  if (error.name === 'AuthRetryableFetchError' || /failed to fetch|networkerror/i.test(error.message)) {
    return new Error('No se puede contactar con el servidor. Comprueba tu conexión y que el proyecto de Supabase siga activo.');
  }
  return new Error((error.code && MENSAJES[error.code]) || error.message);
}

function toAccount(user: { id: string; email?: string } | undefined | null): Account | null {
  return user ? { uid: user.id, email: user.email ?? null } : null;
}

export async function currentAccount(): Promise<Account | null> {
  const { data: { session } } = await supabase.auth.getSession();
  return toAccount(session?.user);
}

/** 'sesion' si ya se puede entrar; 'confirmar' si hay que pasar por el correo. */
export async function register(email: string, password: string, name: string): Promise<'sesion' | 'confirmar'> {
  const { data, error } = await supabase.auth.signUp({
    email: email.trim(),
    password,
    options: {
      data: { name: name.trim().slice(0, 24) },
      emailRedirectTo: `${window.location.origin}/login`,
    },
  });
  if (error) throw traducir(error);
  // Con un correo ya registrado Supabase responde 200 y una lista de identidades
  // vacía, para no delatar qué correos existen. Aquí sí conviene decirlo.
  if (data.user && data.user.identities?.length === 0) {
    throw new Error('Ya hay una cuenta con ese correo. Inicia sesión.');
  }
  return data.session ? 'sesion' : 'confirmar';
}

export async function login(email: string, password: string): Promise<Account> {
  const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw traducir(error);
  const account = toAccount(data.user);
  if (!account) throw new Error('No se pudo iniciar sesión.');
  return account;
}

export async function logout(): Promise<void> {
  const { error } = await supabase.auth.signOut();
  if (error) throw traducir(error);
  // Las URL firmadas siguen abriendo archivos aunque no haya sesión: al salir
  // no se deja ninguna guardada en el dispositivo.
  clearSignedCache();
}

export async function resendConfirmation(email: string): Promise<void> {
  const { error } = await supabase.auth.resend({
    type: 'signup',
    email: email.trim(),
    options: { emailRedirectTo: `${window.location.origin}/login` },
  });
  if (error) throw traducir(error);
}

/* --------------------------- contraseñas --------------------------- */

/* El correo de recuperación lleva a Supabase, que redirige a la app con
 * ?code=... El cliente lo canjea solo (pkce + detectSessionInUrl) y abre una
 * sesión marcada como recuperación: por eso no hace falta ruta /reset, basta
 * con escuchar el evento PASSWORD_RECOVERY en onAuthChange. */
export async function requestPasswordReset(email: string): Promise<void> {
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
    redirectTo: `${window.location.origin}/login`,
  });
  if (error) throw traducir(error);
}

/** Cambia la contraseña de la sesión abierta (ajustes o vuelta del correo). */
export async function updatePassword(password: string): Promise<void> {
  const { error } = await supabase.auth.updateUser({ password });
  if (error) throw traducir(error);
}

/* Confirmar la contraseña actual antes de cambiarla desde ajustes. Sin esto,
 * quien pille el móvil desbloqueado con la sesión abierta se queda la cuenta.
 * signInWithPassword sobre la misma cuenta revalida y renueva la sesión. */
export async function verifyPassword(email: string, password: string): Promise<void> {
  const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw new Error(error.code === 'invalid_credentials' ? 'Esa no es tu contraseña actual.' : traducir(error).message);
}

/**
 * Avisa del arranque, del login, del logout y de los enlaces del correo.
 * El segundo argumento distingue la vuelta desde el correo de recuperación,
 * que abre sesión igual que un login pero exige elegir contraseña nueva.
 */
export function onAuthChange(handler: (account: Account | null, recovery: boolean) => void): () => void {
  const { data } = supabase.auth.onAuthStateChange((event, session) => {
    const account = toAccount(session?.user);
    // Fuera del candado de auth: consultar la base desde dentro del callback lo bloquea.
    setTimeout(() => handler(account, event === 'PASSWORD_RECOVERY'), 0);
  });
  return () => data.subscription.unsubscribe();
}
