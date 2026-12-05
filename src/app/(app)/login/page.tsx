import type { Metadata } from "next";
import CamaraDesechable from "@/components/CamaraDesechable";

export const metadata: Metadata = { title: "Entrar · ReelUs" };

/**
 * Acceso a la app. Aquí aterrizan los enlaces de los correos de Supabase (confirmar cuenta,
 * recuperar contraseña), también los que pide la app Android: el cliente canjea el ?code=
 * solo y, con la sesión abierta, la dirección pasa a /app sin recargar.
 */
export default function LoginPage() {
  return <CamaraDesechable />;
}
