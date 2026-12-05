# ReelUs — web y PWA

Un solo sitio con dos partes:

```
/          → presentación: qué es, cómo funciona, películas, privacidad (estática)
/login     → acceso a la app web (PWA)
/app       → la app web: carretes, cámara, revelado (PWA instalable)
Android    → la app MAUI (repo Multiplataforma/reelus), mismo Supabase
```

La PWA sale de Carretazo (`../carretazo`, que no se toca) con la marca ReelUs. Web y app Android
comparten el mismo proyecto de Supabase: un carrete se crea, se une y se ve igual en las dos.

Next.js 16 (App Router) · React 19 · TypeScript · Tailwind 4 · Supabase (Auth, RPC, Storage,
Realtime). Desplegada en https://reelus.netlify.app.

## Funciones (las mismas que la app Android)

- **Carretes compartidos** (Supabase): crear, unirse con código de 6, disparar, revelar, editar,
  eliminar, compartir el código y ver quién falta por disparar.
- **Cámara libre**: dispara fuera de cualquier carrete con las 17 películas, 3 objetivos, 5
  estilos e intensidad; fechador propio (Carrete / Sí / No y 6 formatos) en el panel FX.
- **Galería local** (IndexedDB, solo en el dispositivo): detalle con la receta, compartir,
  descargar, añadir a un álbum, subir a un carrete compartido y eliminar.
- **Carretes locales**: álbumes privados con fotos de la galería (crear, renombrar, portada,
  añadir/quitar fotos, eliminar), mezclados con los compartidos en inicio con filtro.
- **Subir desde la galería** a un carrete: por la misma cola offline que un disparo, con id de
  captura derivado de foto + carrete (como Android), así que reintentar nunca duplica.
- **Sin cuenta**: cámara, galería y álbumes locales funcionan sin iniciar sesión.
- **Ajustes**: nombre, contraseña, tema, avisos push, conservar originales, borrar caché de
  fotos compartidas y borrar lo local.

## Puesta en marcha

```bash
npm install
cp .env.example .env.local   # rellena al menos las dos de Supabase
npm run dev                   # http://localhost:3000
```

| Variable | Para qué |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | **Obligatoria.** URL del proyecto de Supabase (el mismo que usa Android). |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | **Obligatoria.** Clave **pública** (`anon` o `sb_publishable_…`). Nunca `service_role` ni `sb_secret_…`. |
| `NEXT_PUBLIC_SITE_URL` | Dirección pública del sitio (Open Graph, sitemap, robots). |
| `NEXT_PUBLIC_ANDROID_URL` | Descarga de Android (Drive, Play…). Vacía = "App Android · próximamente". |
| `NEXT_PUBLIC_WEBAPP_URL` | Solo si la PWA se mueve a otra dirección. Vacía = `/login` de este sitio. |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | Opcional: avisos push al revelarse (la clave privada va en la Edge Function). |

Todas son públicas y se incrustan al compilar: al cambiarlas hay que volver a compilar.

## Comprobar y compilar

```bash
npm test && npx tsc --noEmit && npm run lint && npm run build
npm start                     # sirve el build en http://localhost:3000
```

## Estructura

```
src/app/
  layout.tsx          layout raíz mínimo (<html>/<body>); cada parte trae sus estilos
  (site)/             presentación en "/": layout, page, globals.css (paleta de la web)
  (app)/              PWA en "/login" y "/app": layout, app.css, registro del Service Worker
  actions/media.ts    acción de servidor: firma URLs del bucket album-media
  manifest.ts         manifiesto PWA (start_url /app, scope /)
  not-found.tsx       404 común (estilos en línea)
  icon.svg, apple-icon.png, robots.ts, sitemap.ts
src/proxy.ts          sesión de Supabase; solo actúa en /app y /login
src/components/
  CamaraDesechable.tsx  la app (cambia /login ↔ /app según haya sesión)
  landing/              secciones de la presentación, botones, logo
src/features/         álbumes, cámara, películas, fotos, push, tiempo real, UI,
                      local/ (galería, álbumes locales y preferencias del dispositivo)
src/services/         cliente de Supabase, caché, imágenes, observabilidad
src/lib/site.ts       configuración y contenido de la presentación
public/
  sw.js, offline.html Service Worker y página sin conexión
  icons/              iconos PNG del manifiesto (normales y maskable)
next.config.ts        cabeceras de seguridad y CSP (solo permite el host de Supabase)
```

Las películas de `site.ts` son las mismas que el catálogo de la app (`ProfileCatalog`); las
muestras de la presentación son una aproximación en CSS, el revelado real lo hace la app.

## Fotos de muestra

`src/assets/samples/` — paisajes reales con licencia **CC0 1.0** (dominio público: sin copyright
ni atribución obligatoria), de StockSnap. Los créditos se muestran igualmente bajo las películas.

| Archivo | Autor | Origen |
|---|---|---|
| `lago-alpino.jpg` | Aukje Leermakers | https://stocksnap.io/photo/mountain-lake-5IGV8IZMBT |
| `cala-acantilados.jpg` | Bonnie Moreland | https://stocksnap.io/photo/coast-cliff-0WPK4I1Z5O |
| `prado-camino.jpg` | Lili Popper | https://stocksnap.io/photo/green-grass-T1VA15FJXL |
| `playa-atardecer.jpg` | Kristin Hardwick | https://stocksnap.io/photo/beach-sunset-E51N1IF81B |
| `costa-niebla.jpg` | Matt Bango | https://stocksnap.io/photo/coast-cliffs-H17J2YTARL |

Para cambiar una foto, sustituye el archivo (o añade otro en `photos.ts`) y asigna a cada película
la suya con el campo `photo` de `src/lib/site.ts`. Usa solo imágenes CC0 o de dominio público.

## Despliegue (Netlify)

1. **Netlify → Site configuration → Environment variables** (ámbito *Builds*): añade
   `NEXT_PUBLIC_SUPABASE_URL` y `NEXT_PUBLIC_SUPABASE_ANON_KEY`, y si quieres
   `NEXT_PUBLIC_SITE_URL` y `NEXT_PUBLIC_ANDROID_URL`. Sin las de Supabase el build falla a
   propósito. Tras cambiarlas: **Deploys → Trigger deploy**.
2. **Supabase → Authentication → URL Configuration**:
   - Site URL: `https://reelus.netlify.app/login`
   - Redirect URLs: `https://reelus.netlify.app/**` y, para desarrollo, `http://localhost:3000/**`

   Los correos de confirmación y de nueva contraseña (también los pedidos desde la app Android)
   llevan a `/login`.
3. Comprueba en el móvil: iPhone → Safari → Compartir → *Añadir a pantalla de inicio*;
   Android → Chrome → *Instalar app*. Debe abrir directamente en `/app`.
