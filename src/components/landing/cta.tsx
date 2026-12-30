import { ArrowRight, ArrowUpRight, Download } from "lucide-react";
import { site } from "@/lib/site";

type Variant = "solid" | "ghost";

/* La fuente va directa a la variable de next/font: `font-display` no la recoge en esta parte. */
const base =
  "group inline-flex items-center justify-center whitespace-nowrap font-[family-name:var(--font-inter)] font-semibold tracking-[-0.01em]";

const sizes = {
  sm: "min-h-10 gap-1.5 rounded-lg px-4 text-sm",
  md: "min-h-12 gap-2 rounded-xl px-6 text-[15px]",
};

const interactive = "transition-[background-color,border-color,transform] duration-200 active:scale-[0.98] motion-reduce:transition-none";

const variants: Record<Variant, string> = {
  solid: "bg-yellow text-bg hover:bg-[#ffc933]",
  ghost: "border border-line bg-panel text-ink hover:border-muted hover:bg-card",
};

const arrow = "size-4 shrink-0 transition-transform duration-200 group-hover:translate-x-0.5 motion-reduce:transition-none";

const isExternal = (href: string) => /^https?:\/\//.test(href);

/**
 * Abre la PWA. En este mismo sitio es un enlace normal (recarga completa: la app trae sus
 * propios estilos); si se configura en otra dirección, se abre en otra pestaña.
 */
export function WebAppButton({ variant = "solid", size = "md", label = "Usar en el navegador" }: { variant?: Variant; size?: keyof typeof sizes; label?: string }) {
  const external = isExternal(site.webAppUrl);
  const Icon = external ? ArrowUpRight : ArrowRight;
  return (
    <a
      href={site.webAppUrl}
      {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      className={`${base} ${sizes[size]} ${interactive} ${variants[variant]}`}
    >
      {label}
      <Icon className={arrow} strokeWidth={2.25} aria-hidden="true" />
    </a>
  );
}

/** Descarga de Android; sin enlace configurado, un rótulo de "próximamente" que no es un botón. */
export function AndroidButton({ variant = "ghost" }: { variant?: Variant }) {
  if (!site.androidUrl) {
    return (
      <span className={`${base} ${sizes.md} cursor-default border border-dashed border-line text-muted`}>
        App Android · próximamente
      </span>
    );
  }

  return (
    <a href={site.androidUrl} target="_blank" rel="noopener noreferrer" className={`${base} ${sizes.md} ${interactive} ${variants[variant]}`}>
      <Download className="size-4 shrink-0" strokeWidth={2.25} aria-hidden="true" />
      Descargar app Android
    </a>
  );
}
