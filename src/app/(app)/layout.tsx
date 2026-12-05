import type { Metadata, Viewport } from "next";
import "./app.css";
import ServiceWorkerRegister from "./service-worker-register";

/*
 * La PWA: "/login" (acceso) y "/app" (dentro). Pensada sobre todo para móvil, instalada en la
 * pantalla de inicio de iOS y Android.
 */
export const metadata: Metadata = {
  title: "ReelUs",
  description: "Carretes compartidos con revelado diferido.",
  // iOS ignora el manifest para esto: necesita sus propias meta tags, que Next genera a
  // partir de `appleWebApp`. black-translucent = la app dibuja bajo la barra de estado
  // (con viewportFit "cover" y los safe-area insets del CSS).
  appleWebApp: { capable: true, title: "ReelUs", statusBarStyle: "black-translucent" },
  // Evita que iOS convierta números en enlaces de teléfono dentro de la app.
  formatDetection: { telephone: false },
  // La app no se indexa: lo que se busca es la presentación.
  robots: { index: false, follow: false },
};

/* Sin `maximumScale` ni `userScalable: false`: bloquear el zoom es un fallo de
 * accesibilidad y iOS lo ignora. El zoom al enfocar un campo se evita con inputs de 16 px. */
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F2F2F1" },
    { media: "(prefers-color-scheme: dark)", color: "#131010" },
  ],
};

/* El tema elegido a mano vive en localStorage y la app no se monta hasta hidratar: sin esto,
 * quien elija "oscuro" con el sistema en claro vería un fogonazo de la paleta contraria. */
const APLICAR_TEMA = `try{var t=localStorage.getItem('dc:theme');if(t==='claro'||t==='oscuro')document.documentElement.dataset.theme=t==='claro'?'light':'dark';}catch(e){}`;

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: APLICAR_TEMA }} />
      {children}
      <ServiceWorkerRegister />
    </>
  );
}
