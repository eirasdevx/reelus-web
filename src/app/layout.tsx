import type { Metadata } from "next";
import { site } from "@/lib/site";

/*
 * Layout raíz mínimo: solo <html> y <body>. Cada parte trae lo suyo en su propio layout:
 *   · (site) → la presentación en "/": fuentes, Tailwind con la paleta de la web.
 *   · (app)  → la PWA en "/login" y "/app": paleta de la app, tema, Service Worker.
 * Entre una y otra se navega con enlaces normales (recarga completa), así que sus estilos
 * nunca conviven en la misma página.
 */
export const metadata: Metadata = {
  metadataBase: new URL(site.url),
  applicationName: site.name,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // El tema de la app se pinta en <html> antes de hidratar (ver (app)/layout).
    <html lang="es" suppressHydrationWarning>
      {/* margin 0 en línea: la 404 no carga ninguna hoja de estilos y heredaría los 8 px del navegador. */}
      <body style={{ margin: 0 }}>{children}</body>
    </html>
  );
}
