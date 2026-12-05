import { site } from "@/lib/site";

const base =
  "inline-flex min-h-12 items-center justify-center gap-2 rounded-md px-5 font-display text-sm uppercase tracking-wide transition-colors";

const isExternal = (href: string) => /^https?:\/\//.test(href);

/**
 * Abre la PWA. En este mismo sitio es un enlace normal (recarga completa: la app trae sus
 * propios estilos); si se configura en otra dirección, se abre en otra pestaña.
 */
export function WebAppButton({ variant = "solid", label = "Usar en el navegador" }: { variant?: "solid" | "ghost"; label?: string }) {
  const style =
    variant === "solid"
      ? "bg-yellow text-bg hover:bg-[#ffc933]"
      : "border border-line text-ink hover:border-yellow hover:text-yellow";
  const external = isExternal(site.webAppUrl);
  return (
    <a
      href={site.webAppUrl}
      {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      className={`${base} ${style}`}
    >
      {label}
      <span aria-hidden="true">{external ? "↗" : "→"}</span>
    </a>
  );
}

/** Descarga de Android; sin enlace configurado, un rótulo de "próximamente" que no es un botón. */
export function AndroidButton({ variant = "ghost" }: { variant?: "solid" | "ghost" }) {
  const style =
    variant === "solid"
      ? "bg-yellow text-bg hover:bg-[#ffc933]"
      : "border border-line text-ink hover:border-yellow hover:text-yellow";

  if (!site.androidUrl) {
    return (
      <span className={`${base} cursor-default border border-dashed border-line text-muted`}>
        App Android · próximamente
      </span>
    );
  }

  return (
    <a href={site.androidUrl} target="_blank" rel="noopener noreferrer" className={`${base} ${style}`}>
      Descargar app Android
    </a>
  );
}
