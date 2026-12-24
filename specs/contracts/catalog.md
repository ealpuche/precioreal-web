# Contrato: catálogo por tienda (JSON estático en R2)

Productor: ealpuche/price-crawler-saas#128 · Consumidor: esta web (#3)
Base: https://feed.precioreal.mx · Bucket: precioreal-public

Lectura desde esta web (#67): por el binding de R2 `CATALOG` cuando existe en el entorno de
Pages, con la clave del recurso tal cual (`cyberpuerta/products/KPM-610B.json`, sin codificar);
por HTTP a la base cuando no. El feed sirve la raíz del bucket, así que clave y ruta son la
misma cadena. Los objetos se publican sin `Content-Encoding`: el consumidor los parsea como
JSON UTF-8 directo.

Nombres de recurso al estilo Richardson nivel 1: si un día hay API (nivel 2), las URIs no cambian.

## Recursos

`{tienda}/products/index.json` — la web ya no lo lee (#86): abrirlo costaba más CPU que el tope
del plan Free. El productor lo sigue publicando.

- `generated_at`, `site`, `window_days` (int), `count`
- `products[]`: `sku`, `slug` (clave de R2 bajo la que vive la ficha; opcional mientras el
  backfill propaga), `name`, `url`, `image_url` (null|string), `category` (null|string),
  `price`, `obs` (int), `since` (ISO), `available` (bool), `is_from_price` (bool),
  `status` (opcional, mismo dominio que en `{slug}.json`), `first_seen_at` (ISO, opcional)
  - `typical_90d`, `min_90d` — **solo cuando `status` es `"ok"`**

`{tienda}/products/{slug}.json`

- `sku`, `slug` (la clave de este mismo recurso; opcional mientras el backfill propaga),
  `name`, `url`, `image_url`, `category`, `site`, `generated_at`, `window_days` (int)
- `current`: `{ price, since, available }`
- `status`: `"ok"` | `"insufficient_history"` (opcional; ausente equivale a `"ok"`)
- `obs`, `first_seen_at` (ISO, opcional — las fichas anteriores a #131 no lo traen),
  `is_from_price` (bool, opcional)
- `typical_90d`, `min_90d`, `max_90d` — **solo cuando `status` es `"ok"`**
- `series[]`: `[first_seen_at, price, available]` — solo `is_available=true`, historial
  COMPLETO, orden ascendente

`{tienda}/urls/{00..ff}.json` (price-crawler-saas#272)

- `{ "version": 1, "urls": { "<enlace normalizado>": "<slug>" } }`
- El nombre es el primer byte, en hexadecimal, del SHA-256 del enlace normalizado (host en
  minúsculas sin `www.`, más la ruta). `tests/fixtures/url_key_vectors.json` es copia exacta
  del archivo del productor: un cambio va en los dos repos.
- Las 256 partes existen siempre, aunque estén vacías. Una ausente es un fallo de publicación,
  no "el producto no existe".

`{tienda}/sitemap/files.json` y `{tienda}/sitemap/{n}.xml` (price-crawler-saas#272)

- `files.json`: `{ "version": 1, "files": [{ "n", "urls", "lastmod" }] }`, `n` desde 1.
- `{n}.xml`: el sitemap ya escrito, máximo 50,000 fichas. La web lo entrega sin leerlo.
- Solo entran productos con `status` `"ok"`.

Estos archivos solo se leen por el binding: el feed público no los sirve.

## Reglas

- Precios: string decimal con 2 decimales. Fechas: ISO-8601 UTC.
- `{tienda}` es el slug del nombre del sitio (`cyberpuerta` hoy; `ddtech`, `pcel` después).
- `window_days` documenta la ventana real usada para `typical_90d`/`min_90d`/`max_90d`; no
  asumir 90 fijo pese al nombre de los campos.
- `series` es el historial completo, pero la web solo publica los últimos 90 días
  (`src/lib/public-window.ts`, #84). El recorte ocurre en el servidor: ningún punto anterior
  llega al HTML, salvo el precio vigente al inicio de la ventana, con la fecha del inicio.
- `typical_90d` se calcula con la misma función que usa el detector del canal
  (`load_price_levels` + `compute_typical_price`). Un número distinto en la UI y en Telegram
  es un bug.
- Campos nuevos se agregan; nunca se renombran ni se quitan sin issue en ambos repos.
- `series` no está paginada. Si un SKU supera ~2000 puntos, el productor emite `series`
  diezmada más `series_full_url`; issue coordinado en ambos repos antes de rebasar el umbral.
- Tipos espejo en `src/contracts/catalog.ts`. Desde #40 existe un fixture real producido por
  el crawler (`tests/fixtures/kpm-610b.json`, `generated_at` 2026-10-20) que usan los tests de
  `src/lib/history.ts`. Los tests de `catalog.ts` siguen con literales escritos a mano
  (`sampleProduct`, `makeProduct()`); pasarlos al fixture queda pendiente (CR PR #7, H1).
- `is_from_price` en `{slug}.json` es **opcional para el consumidor**: lo agrega
  price-crawler-saas#132, pero las fichas publicadas antes de ese cambio no lo traen hasta que
  el backfill diario las reescriba. La UI trata su ausencia como `false`, nunca como un error
  de forma: exigirlo convertiría cada ficha vieja en un 502 por un campo que solo antepone una
  palabra al precio.
- `status` es **opcional para el consumidor**: lo agrega price-crawler-saas#131, y las fichas
  publicadas antes no lo traen hasta que el backfill las reescriba. Ausente equivale a `"ok"`,
  que es lo que esas fichas son: solo se publicaban productos con historial suficiente.
- Cuando `status` es `"insufficient_history"` el productor **no** emite `typical_90d`,
  `min_90d` ni `max_90d`. Fabricar una estadística de ventana para un producto con dos
  observaciones es justo lo que el productor evita; el consumidor no debe derivarla del precio
  actual para rellenar el hueco.
- **Cuando la ruta se deriva del catálogo**, se construye con `slug` y no con `sku`: miles de
  productos activos tienen un sku con espacios o caracteres que no pueden ir en una clave, y su
  ficha vive bajo un slug derivado. `slug` es opcional para el consumidor mientras el backfill
  propaga; ausente, se cae a `sku`, que **solo** es correcto cuando `slug == sku`. Eso no es un
  invariante: el productor recorta guiones de los extremos y omite nombres reservados, así que
  un sku como `-ABC-` pasa el charset de ruta pero su ficha vive en `ABC` (medido 2026-09-09:
  cero skus activos en ese caso, pero el catálogo cambia).
- **Excepción conocida**: `/buscar` con un código tecleado construye la ruta directamente con
  lo que escribió el usuario, sin consultar el catálogo, así que ahí no hay slug que usar. Para
  un sku cuyo slug difiera, ese camino da 404; hoy no ocurre y resolverlo exigiría consultar el
  mapa también en la búsqueda por código.
- `generated_at` de `{slug}.json` es la fecha en que el productor escribió esa ficha por
  última vez. Desde price-crawler-saas#183 (desplegado el 2026-10-01) el productor no
  reescribe una ficha cuyo contenido no cambió, así que una ficha estable conserva una
  fecha anterior a la última corrida. La UI la rotula "actualizado {fecha}" y nunca
  sustituye una fecha ausente o ilegible por la hora de la visita. Hoy no existe un dato
  publicado que pruebe cuándo se observó un producto por última vez: el `Last-Modified`
  de `index.json` solo dice cuándo corrió el exportador, que corre aunque el crawler esté
  detenido (ealpuche/price-crawler-saas#185).

## Recurso ausente (producto sin ficha en R2)

Con price-crawler-saas#131 desplegado, un 404 en `{slug}.json` solo significa que el producto no
existe en el catálogo o no está activo en la tienda. Los productos activos con historial
insuficiente ahora se publican con `status: "insufficient_history"`.
