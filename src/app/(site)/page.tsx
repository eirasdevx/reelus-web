import { Faq, FinalCta, Films, Footer, Header, Hero, HowItWorks, Platforms, Privacy } from "@/components/landing/sections";

/** Web de presentación. Estática: se genera entera al compilar. */
export default function Home() {
  return (
    <>
      <Header />
      <main>
        <Hero />
        <HowItWorks />
        <Films />
        <Platforms />
        <Privacy />
        <Faq />
        <FinalCta />
      </main>
      <Footer />
    </>
  );
}
