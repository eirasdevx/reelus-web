import Link from "next/link";
import { faqs, films, site, type FilmCategory } from "@/lib/site";
import { AndroidButton, WebAppButton } from "./cta";
import { FilmFrame } from "./film-frame";
import { samplePhotos } from "./photos";
import { LogoMark, Wordmark } from "./logo";

function Kicker({ children }: { children: React.ReactNode }) {
  return <p className="font-mono text-xs uppercase tracking-[0.2em] text-amber">{children}</p>;
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h2 className="font-display text-3xl uppercase leading-none tracking-tight sm:text-4xl">{children}</h2>;
}

/** La banda amarilla/roja de la marca. */
function Band({ className = "" }: { className?: string }) {
  return <div className={`h-1.5 bg-[linear-gradient(90deg,var(--color-yellow)_0_58%,var(--color-red)_58%)] ${className}`} />;
}

export function Header() {
  return (
    <header className="sticky top-0 z-20 border-b border-line/60 bg-bg/85 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <Link href="/" aria-label="ReelUs, inicio">
          <Wordmark />
        </Link>
        <nav aria-label="Secciones" className="hidden items-center gap-6 font-mono text-xs uppercase tracking-widest text-muted md:flex">
          <a href="#como-funciona" className="hover:text-ink">Cómo funciona</a>
          <a href="#peliculas" className="hover:text-ink">Películas</a>
          <a href="#app-o-web" className="hover:text-ink">App o web</a>
          <a href="#privacidad" className="hover:text-ink">Privacidad</a>
        </nav>
        <a
          href={site.webAppUrl}
          className="rounded-md bg-yellow px-3.5 py-2 font-display text-xs uppercase tracking-wide text-bg hover:bg-[#ffc933]"
        >
          Entrar <span aria-hidden="true">→</span>
        </a>
      </div>
    </header>
  );
}

export function Hero() {
  const strip = films.filter((f) => ["golden400", "disposable", "mono400", "ccd2005"].includes(f.id));
  return (
    <section className="relative overflow-hidden">
      <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 py-16 sm:px-6 md:grid-cols-[1.1fr_1fr] md:py-24">
        <div className="space-y-7">
          <Kicker>{site.tagline}</Kicker>
          <h1 className="font-display text-[2.6rem] uppercase leading-[0.95] tracking-tight sm:text-6xl">
            La cámara de carrete que se revela{" "}
            <span className="text-yellow">con tus amigos</span>
          </h1>
          <p className="max-w-xl text-lg leading-relaxed text-muted">
            Elige una película —analógica, desechable o la digital de los 2000—, dispara, y comparte
            un carrete con tu gente. Nadie ve nada hasta el día del revelado. Entonces, todos a la vez.
          </p>
          <div className="flex flex-col gap-3 sm:flex-row">
            <WebAppButton />
            <AndroidButton />
          </div>
          <p className="font-mono text-xs text-muted">
            En iPhone y Android se instala como una app desde el navegador, sin tienda.
          </p>
        </div>

        {/* Tira de negativos con cuatro películas */}
        <div className="relative px-2">
          <div className="-rotate-3 rounded-sm bg-film p-0 shadow-2xl shadow-black/60">
            <div className="sprockets h-4" />
            <div className="grid grid-cols-2 gap-2 px-2">
              {strip.map((film) => (
                <figure key={film.id} className="space-y-1">
                  <FilmFrame film={film} priority />
                  <figcaption className="font-mono text-[10px] uppercase tracking-widest text-[#d9b27c]">{film.name}</figcaption>
                </figure>
              ))}
            </div>
            <div className="sprockets h-4" />
          </div>
        </div>
      </div>
      <Band />
    </section>
  );
}

const steps = [
  {
    n: "01",
    title: "Carga un carrete",
    text: "Ponle nombre, fecha de revelado, cuántos disparos tiene cada persona y qué película lleva. Pasa el código de 6 a tu gente.",
  },
  {
    n: "02",
    title: "Dispara sin mirar",
    text: "Como con una cámara de verdad: haces la foto y se queda en el bote. Nadie ve ninguna, tampoco las suyas.",
  },
  {
    n: "03",
    title: "Revelado",
    text: "Llega la fecha y el carrete se revela para todos a la vez: las fotos de todos, con la película que elegisteis.",
  },
];

export function HowItWorks() {
  return (
    <section id="como-funciona" className="scroll-mt-20 border-b border-line/60">
      <div className="mx-auto max-w-6xl space-y-10 px-4 py-20 sm:px-6">
        <div className="space-y-3">
          <Kicker>Cómo funciona</Kicker>
          <SectionTitle>Como un carrete de verdad</SectionTitle>
        </div>
        <ol className="grid gap-4 md:grid-cols-3">
          {steps.map((step) => (
            <li key={step.n} className="rounded-lg border border-line bg-panel p-6">
              <p className="font-mono text-sm text-yellow">{step.n}</p>
              <h3 className="mt-3 font-display text-xl uppercase">{step.title}</h3>
              <p className="mt-2 leading-relaxed text-muted">{step.text}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

const categories: FilmCategory[] = ["Analógico", "Cine", "B/N", "Instantánea", "Desechable", "Digital"];

/** Una sola rejilla, ordenada por familia (sin filas medio vacías). */
const sortedFilms = [...films].sort((a, b) => categories.indexOf(a.category) - categories.indexOf(b.category));

export function Films() {
  return (
    <section id="peliculas" className="scroll-mt-20 border-b border-line/60 bg-panel/40">
      <div className="mx-auto max-w-6xl space-y-10 px-4 py-20 sm:px-6">
        <div className="space-y-3">
          <Kicker>{films.length} películas, más el original sin filtro</Kicker>
          <SectionTitle>Analógico, desechable y digital de los 2000</SectionTitle>
          <p className="max-w-2xl text-muted">
            Cada película cambia el color, el contraste, el grano y hasta la fecha impresa en la esquina.
            En la app se ven en vivo en el visor, antes de disparar.
          </p>
        </div>

        <ul className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 lg:grid-cols-4">
          {sortedFilms.map((film) => (
            <li key={film.id} className="space-y-2">
              <FilmFrame film={film} className="ring-1 ring-line" />
              <div className="space-y-0.5">
                <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-amber">{film.category}</p>
                <p className="font-display text-sm uppercase">{film.name}</p>
                <p className="text-sm leading-snug text-muted">{film.description}</p>
              </div>
            </li>
          ))}
        </ul>
        <p className="font-mono text-xs leading-relaxed text-muted">
          Muestras aproximadas hechas en el navegador; el revelado real lo hace la app. Fotos de
          paisaje de dominio público (CC0) de StockSnap:{" "}
          {Object.values(samplePhotos).map((photo, i, all) => (
            <span key={photo.source}>
              <a href={photo.source} target="_blank" rel="noopener noreferrer" className="underline decoration-line underline-offset-2 hover:text-ink">
                {photo.author}
              </a>
              {i < all.length - 1 ? ", " : "."}
            </span>
          ))}
        </p>
      </div>
    </section>
  );
}

export function Platforms() {
  return (
    <section id="app-o-web" className="scroll-mt-20 border-b border-line/60">
      <div className="mx-auto max-w-6xl space-y-10 px-4 py-20 sm:px-6">
        <div className="space-y-3">
          <Kicker>Dos formas de usarlo</Kicker>
          <SectionTitle>App o navegador, los mismos carretes</SectionTitle>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <article className="flex flex-col gap-5 rounded-lg border border-line bg-panel p-6">
            <div>
              <p className="font-mono text-xs uppercase tracking-widest text-yellow">App Android</p>
              <h3 className="mt-2 font-display text-2xl uppercase">La cámara completa</h3>
            </div>
            <ul className="space-y-2 text-muted">
              <li>· Películas en vivo en el visor, objetivos ojo de pez y soft focus.</li>
              <li>· Galería y álbumes locales que funcionan sin cuenta y sin conexión.</li>
              <li>· Tus carretes compartidos, con cuenta atrás hasta el revelado.</li>
            </ul>
            <div className="mt-auto">
              <AndroidButton variant="solid" />
            </div>
          </article>
          <article className="flex flex-col gap-5 rounded-lg border border-line bg-panel p-6">
            <div>
              <p className="font-mono text-xs uppercase tracking-widest text-yellow">Web · iPhone y Android</p>
              <h3 className="mt-2 font-display text-2xl uppercase">Sin tienda de apps</h3>
            </div>
            <ul className="space-y-2 text-muted">
              <li>· Crea un carrete o únete con el código desde el navegador.</li>
              <li>· Dispara con la cámara del móvil y mira el revelado con todos.</li>
              <li>
                · Instálala como app: en <strong className="text-ink">iPhone</strong>, Safari → Compartir →
                «Añadir a pantalla de inicio»; en <strong className="text-ink">Android</strong>, Chrome → menú →
                «Instalar aplicación».
              </li>
            </ul>
            <div className="mt-auto">
              <WebAppButton label="Abrir la app web" />
            </div>
          </article>
        </div>
      </div>
    </section>
  );
}

const promises = [
  ["Sin redes sociales", "No hay perfiles públicos, seguidores ni likes."],
  ["Sin anuncios ni rastreadores", "Ni publicidad ni analítica de terceros."],
  ["Lo tuyo, en tu móvil", "Lo que fotografías se queda en el dispositivo hasta que tú lo añades a un carrete."],
  ["Solo tu gente", "Un carrete compartido solo lo ve quien tiene el código y se ha unido."],
];

export function Privacy() {
  return (
    <section id="privacidad" className="scroll-mt-20 border-b border-line/60 bg-panel/40">
      <div className="mx-auto max-w-6xl space-y-10 px-4 py-20 sm:px-6">
        <div className="space-y-3">
          <Kicker>Privacidad</Kicker>
          <SectionTitle>Recuerdos, no contenido</SectionTitle>
        </div>
        <ul className="grid gap-4 sm:grid-cols-2">
          {promises.map(([title, text]) => (
            <li key={title} className="rounded-lg border border-line bg-bg p-6">
              <h3 className="font-display text-lg uppercase">{title}</h3>
              <p className="mt-2 text-muted">{text}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export function Faq() {
  return (
    <section id="preguntas" className="scroll-mt-20">
      <div className="mx-auto max-w-3xl space-y-8 px-4 py-20 sm:px-6">
        <div className="space-y-3">
          <Kicker>Preguntas</Kicker>
          <SectionTitle>Lo que suele preguntarse</SectionTitle>
        </div>
        <div className="divide-y divide-line rounded-lg border border-line">
          {faqs.map((item) => (
            <details key={item.q} className="group p-5">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold">
                {item.q}
                <span aria-hidden="true" className="font-mono text-yellow transition-transform group-open:rotate-45">+</span>
              </summary>
              <p className="mt-3 leading-relaxed text-muted">{item.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

export function FinalCta() {
  return (
    <section className="border-t border-line/60">
      <div className="mx-auto flex max-w-6xl flex-col items-center gap-6 px-4 py-20 text-center sm:px-6">
        <LogoMark className="h-24 w-auto" strokeWidth={12} />
        <h2 className="font-display text-3xl uppercase sm:text-4xl">Carga el primer carrete</h2>
        <div className="flex flex-col gap-3 sm:flex-row">
          <WebAppButton />
          <AndroidButton />
        </div>
      </div>
    </section>
  );
}

export function Footer() {
  return (
    <footer className="mt-auto">
      <Band />
      <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-8 font-mono text-xs text-muted sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <p>© {site.maker} · {site.name}</p>
        <p>{site.tagline}</p>
      </div>
    </footer>
  );
}
