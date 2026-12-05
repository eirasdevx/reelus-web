import Link from "next/link";

/* 404 común: el layout raíz no trae estilos (cada parte lleva los suyos), así que va en línea. */
export default function NotFound() {
  return (
    <main
      style={{
        minHeight: "100dvh", display: "grid", placeItems: "center", padding: 24, textAlign: "center",
        background: "#121010", color: "#EDE2CE", fontFamily: "ui-monospace, monospace",
      }}
    >
      <div>
        <p style={{ letterSpacing: ".2em", color: "#E08A1E", fontSize: 12 }}>404 · FOTOGRAMA VELADO</p>
        <h1 style={{ fontFamily: "system-ui, sans-serif", fontWeight: 900, fontSize: 28, margin: "12px 0 20px" }}>
          Aquí no hay nada revelado
        </h1>
        <Link href="/" style={{ color: "#F2B705", marginRight: 20 }}>Inicio</Link>
        <a href="/login" style={{ color: "#F2B705" }}>Abrir la app</a>
      </div>
    </main>
  );
}
