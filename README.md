# precioreal-web

Frontend de PrecioReal.mx — Astro en Cloudflare Pages (ADR-001, ADR-002).

## Páginas

- `/` portada: buscador como acción principal, cobertura publicada y canales secundarios.
- `/buscar` resuelve código o enlace de Cyberpuerta a su ficha.
- `/{tienda}/{slug}` ficha: veredicto, ancla habitual → hoy, gráfica, historial en frases y
  tabla de cambios (todo en el HTML del servidor, `src/lib/history.ts`).
- `/datos` Datos para negocios (prerenderizada; contacto por correo).

Identidad visual: `src/styles/tokens.css`, `src/components/Symbol.astro`. La guía vive en
`ealpuche/precioreal-brand`; el diseño de pantallas en V0.

## Contratos

- Catálogo: `specs/contracts/catalog.md` (fichas e índice por tienda en R2).
- Feed de ofertas (`public/deals.json`): ya no lo consume la web desde #40; lo usa el canal.
- Captura: POST /api/subscribe { email, turnstileToken } → 200 {ok:true} | 400 | 500

## Bindings requeridos en Pages

- KV: SUBSCRIBERS → precioreal-subscribers (d5841532f55d4718a5ab3c16845a83b3)
- Secret: TURNSTILE_SECRET
- D1: EVENTS_DB → precioreal-events (Production) / precioreal-events-dev (Preview)
- R2: CATALOG → precioreal-public (solo Production). Opcional: sin él, el catálogo se lee
  por HTTP, que es como leen los previews (ver "Catálogo por binding de R2")

## Local

```bash
npm ci && npm run dev
```

Nota: crear `.dev.vars` con `TURNSTILE_SECRET=...` para probar suscripción localmente.

En `astro dev` el catálogo se lee de un bucket de R2 simulado (`CATALOG` en
`wrangler.jsonc`), que arranca vacío: las fichas dan 404 y el sitemap 503 hasta sembrarlo.
Para sembrar la ficha de prueba:

```bash
npx wrangler r2 object put precioreal-public-dev/cyberpuerta/products/KPM-610B.json \
  --file tests/fixtures/kpm-610b.json --local
```

Con eso `/cyberpuerta/KPM-610B` responde 200 con `X-Catalog-Source: r2`. Para leer el feed
real por HTTP en local, comenta el bloque `r2_buckets` de `wrangler.jsonc`.

### Pruebas con navegador (#88)

```bash
npm run build && npm run test:navegador
```

Playwright recorre `dist/` con el Chrome instalado, en escritorio y celular, sobre un catálogo
de muestra local que escribe `tests/navegador/sembrar.mjs`. No toca la red ni un bucket real.
El CI las corre en cada PR.

## Despliegue (Pages)

> **Precondición de merge.** Actualizar la configuración del proyecto en el dashboard de Pages
> ANTES de fusionar a `main`. La configuración anterior (output directory `public`, sin build
> command) publica un directorio que ya no existe: la landing queda caída. Ocurrió en el primer
> deploy de esta rama.

- Build command: `npm run build`
- Build output directory: `dist`
- Variable de entorno: `NODE_VERSION=22`
- Variables públicas solo en **Production**: `PUBLIC_CF_BEACON_TOKEN` (Web Analytics) y
  `PUBLIC_GA_MEASUREMENT_ID` (Google Analytics 4, forma `G-XXXXXXXX`; con otra forma GA4
  queda apagado sin aviso: verificar en el HTML de producción que aparece
  `googletagmanager` tras el despliegue)
- Bindings: KV `SUBSCRIBERS` → `precioreal-subscribers`; D1 `EVENTS_DB` →
  `precioreal-events` (Production) y `precioreal-events-dev` (Preview); secreto
  `TURNSTILE_SECRET`
- El entorno **Preview** tiene su propia configuración: sin `TURNSTILE_SECRET` ahí, la
  suscripción responde `server_misconfigured` en los previews de PR.

### Catálogo por binding de R2 (#67)

Las rutas SSR (ficha, `/buscar`, `/ir/` y sitemaps) leen el catálogo con el binding de R2
`CATALOG` cuando existe, y por HTTP a `feed.precioreal.mx` cuando no
(`src/lib/catalog.ts`). Por el binding la lectura no pasa por la zona `precioreal.mx`: ni
WAF ni Bot Fight Mode, que del 5 al 26 de octubre de 2026 bloqueó esos subrequests y dejó
las fichas en 502 y el sitemap en 503.

El binding se crea a mano, solo en Production, y el código puede desplegarse antes: sin
binding todo sigue por HTTP, como antes de #67.

1. Dashboard de Cloudflare → Workers & Pages → `precioreal-web` → Settings → Bindings.
2. Con el entorno **Production** elegido: Add → R2 bucket → Variable name `CATALOG`,
   bucket `precioreal-public`. Guardar.
3. El entorno **Preview** se queda sin binding y lee por HTTP. Un binding de R2 da lectura
   y escritura: con él, el código de cualquier PR, incluidos los de Dependabot, correría
   en un preview con permiso de escribir y borrar en el bucket de producción.
4. Los bindings aplican al siguiente despliegue: relanzar el último de Production (Retry
   deployment) o esperar al próximo merge.
5. Verificar qué vía quedó activa:

   ```bash
   curl -sI https://precioreal.mx/sitemap.xml | grep -i x-catalog-source
   curl -sI https://precioreal.mx/cyberpuerta/KPM-610B | grep -i x-catalog-source
   ```

   `x-catalog-source: r2` es el binding; `http` es que el worker que respondió no lo tiene.

Con el binding activo no hay respaldo por HTTP: un fallo de R2 da el mismo 502 (ficha) o
503 (sitemap) que antes daba un fallo del feed, y deja `{"t":"catalog_error","via":"r2",…}`
en la consola del worker. Para revertir, quitar el binding `CATALOG` del entorno y
redesplegar: vuelve a leer por HTTP sin tocar el código.

Costo: sin medir. Cada lectura por binding es una operación Class B de R2. Antes solo la
generaba el dominio `feed.precioreal.mx` cuando su caché de borde no tenía el objeto; ahora
la genera cada vista de ficha y cada `/ir/`. Falta el dato de operaciones por día frente a
la cuota de la cuenta (#67).

## Métricas

Tres fuentes, con retención distinta.

**Cloudflare Web Analytics** — visitas y páginas vistas, sin cookies ni banner
de consentimiento. Dashboard de Cloudflare → Analytics & Logs → Web Analytics →
precioreal.mx. Solo cuenta cuando el build se hace con `PUBLIC_CF_BEACON_TOKEN`,
que se define únicamente en el entorno Production de Pages: previews y local no
cuentan. El sitio usa el snippet manual, no la inyección automática de
Cloudflare: con las dos activas, cada página cargaría dos beacons y las visitas
se contarían doble. Los bloqueadores de anuncios pueden impedir la carga del
beacon; es una métrica de referencia, no un conteo exacto.

**Google Analytics 4** (#64) — adquisición (de dónde llegan las visitas), sesiones y,
enlazado con Search Console, qué búsquedas de Google traen tráfico. Usa cookies; sin
banner por decisión de Elmer (2026-10-25), con aviso en `/datos#medicion`. Google
Signals y la personalización de anuncios van apagados (`src/lib/analytics.ts`). Solo
carga con `PUBLIC_GA_MEASUREMENT_ID` (Production). Recibe la URL completa de cada
página, incluido el texto buscado en `/buscar?q=…` (búsqueda en el sitio). `track()`
manda a GA4 el mismo evento que a D1; los clics vía `/ir/` (Telegram, feed) son
redirects de servidor y GA4 no los ve: para eso está D1.

**Eventos de producto** — una fila por evento en la base D1 `precioreal-events`
(tabla `events`: `ts`, `evento`, `tienda`, `slug`, `origen`, `props`). Se consulta
en el dashboard de Cloudflare → Storage & databases → D1 → precioreal-events →
Console. Los previews de PR escriben en `precioreal-events-dev`. Cada evento
también imprime una línea JSON `{"t":"evt",…}` en la consola del worker, visible
solo en vivo: Cloudflare Pages no almacena logs.

Regla de ubicación: un evento se emite en servidor si el servidor ya ve la
acción (búsquedas, altas de alerta) y en cliente solo si nunca la ve (un clic
hacia otro sitio).

| Evento          | Dónde se emite                                                          | Props                                    |
| --------------- | ----------------------------------------------------------------------- | ---------------------------------------- |
| `buscar`        | Servidor, en `/buscar`, una vez por búsqueda, también las que redirigen | `modo`, `resultados`, `resultado`, `ms`  |
| `salida_tienda` | Cliente, clic en "Ver en {tienda}" de la ficha; servidor, en `/ir/`     | `tienda`, `slug`, `origen` (solo `/ir/`) |
| `alerta_alta`   | Servidor, desde el endpoint de #17 (aún no se emite)                    | `tienda`                                 |

Cómo leer `salida_tienda`:

- `origen` (columna y prop) vale `telegram`, `feed` u `otro` cuando el clic pasó por
  `/ir/{tienda}/{slug}?de=…`, la ruta que usan los enlaces de las ofertas (web#60); `otro`
  es un `de` ausente o desconocido. Los clics desde la ficha no pasan por `/ir/` y dejan
  `origen` en null. `/api/event` rechaza un `origen` enviado por el navegador.
- `/ir/` redirige (302, sin caché) a la URL del producto que dice la ficha del feed, nunca
  a una que venga en la petición, y solo si su host es el de la tienda. Si la ficha no
  existe o el feed falla, manda a la ficha propia sin registrar el clic. `robots.txt` la
  excluye para que los rastreadores no cuenten clics.

Cómo leer `buscar`:

- `modo`: `sku` (código), `url` (enlace, aunque no se pueda leer) o `texto` (un nombre tecleado: espacios sin `http(s)://`; es la demanda de búsqueda por nombre, #15). Hasta el 2026-10-22 (PR #62) `texto` no se emitía: un nombre con espacios contaba como `url`/`ilegible`, así que esa serie cambia de significado en esa fecha (antes mezclaba nombres y enlaces ilegibles; desde entonces solo enlaces). Un nombre de una sola palabra: si cumple el charset de SKU (`monitor`) sigue en `sku`; si lleva punto (`Cámara.4K`) sigue en `url`/`tienda_desconocida`; si no cumple el charset ni lleva punto (`cámara`) pasa de `url`/`tienda_desconocida` a `texto`/`ilegible`. Distinguir un SKU de una palabra exigiría consultar el catálogo.
- `resultados`: en `sku` y `url` vale 1 si la búsqueda redirige a una ficha y 0 si
  no. En `sku` el redirect no comprueba que la ficha exista: cuenta propuestas,
  no aciertos.
- `ms`: espera de red, no tiempo de proceso. En Workers, `Date.now()` solo avanza
  tras una operación de entrada/salida, así que suele valer 0 salvo cuando se
  consulta el índice.
- Una búsqueda cuyo evento no valida se registra aparte como
  `{"t":"evt_invalid",…}`. Si aparece, `RESULTADOS_BUSCAR` y `src/lib/buscar.ts` se
  desincronizaron.

Los eventos nunca incluyen el texto tecleado, la IP ni el user agent. Cloudflare
Pages no guarda el registro de invocación: la URL de cada petición solo es visible
en vivo.

**Límites:** `/api/event` solo acepta `salida_tienda`; `buscar` y `alerta_alta` se
rechazan con 400 porque los emite el servidor. El endpoint no tiene límite de tasa
en el código: cualquier POST same-origin válido deja una fila. Los eventos son una
señal orientativa y se contrastan con Web Analytics. Antes de que una decisión
dependa del volumen absoluto hace falta la regla de borde descrita en #32.

**Retención:** D1 conserva las filas hasta que se borren. El plan gratuito admite
100,000 filas escritas al día; al rebasarlo las escrituras fallan sin cargo y el
sitio sigue respondiendo (el fallo queda como `evt_store_error` en la consola).
Cada evento cuesta una fila escrita. La carga a la base principal se sigue en
price-crawler-saas#188.
