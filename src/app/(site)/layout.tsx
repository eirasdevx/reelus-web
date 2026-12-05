import type { Metadata, Viewport } from "next";
import { Archivo_Black, IBM_Plex_Mono, Inter } from "next/font/google";
import { site } from "@/lib/site";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });
const archivo = Archivo_Black({ variable: "--font-archivo", subsets: ["latin"], weight: "400" });
const plexMono = IBM_Plex_Mono({ variable: "--font-plex-mono", subsets: ["latin"], weight: ["400", "600"] });

const title = "ReelUs — la cámara de carrete que se revela con tus amigos";

export const metadata: Metadata = {
  title: { default: site.name, template: "%s · ReelUs" },
  description: site.description,
  openGraph: {
    type: "website",
    locale: "es_ES",
    siteName: site.name,
    title,
    description: site.description,
  },
  twitter: { card: "summary_large_image", title, description: site.description },
};

export const viewport: Viewport = {
  themeColor: "#121010",
};

/** La web de presentación (solo "/"). */
export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={`${inter.variable} ${archivo.variable} ${plexMono.variable} flex min-h-dvh flex-col overflow-x-clip font-sans antialiased`}>
      {children}
    </div>
  );
}
