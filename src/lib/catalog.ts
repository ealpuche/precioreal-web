import type { CatalogProduct } from "../contracts/catalog";
import { SKU_RE } from "./sku";

const FEED_BASE = "https://feed.precioreal.mx";

// Único slug real hoy (catalog.md: ddtech, pcel después). Sin esta guarda, cualquier ruta de
// dos segmentos —incluido el ruido de escáneres contra /wp-admin, /.env, etc.— disparaba una
// invocación de worker más una lectura a R2 antes de responder 404 (CR PR #7, H3 ronda 1).
const TIENDAS_VALIDAS = new Set(["cyberpuerta"]);

// Sin esto, un upstream que se cuelga (no responde ni falla) deja la respuesta bloqueada hasta
// que el runtime corte la invocación: el usuario no ve ni el 502 ni contenido (CR PR #7, H2).
const UPSTREAM_TIMEOUT_MS = 5000;

// Forma mínima del binding de R2 que este módulo usa (mismo criterio que `EventsDb`: el
// proyecto no depende de @cloudflare/workers-types). `get` resuelve a null cuando la clave
// no existe.
export type CatalogBucket = {
  get(
    key: string,
  ): Promise<{ json(): Promise<unknown>; body: ReadableStream } | null>;
};

// Subconjunto estructural de `locals.runtime`. Todo es opcional: el binding `CATALOG` se
// crea a mano en el dashboard de Pages, así que puede no existir (tests, un preview sin
// configurar, producción antes de crearlo o después de quitarlo para revertir).
export type CatalogRuntime = { env?: { CATALOG?: unknown } } | undefined;

export type CatalogSource = "r2" | "http";

/** Cabecera de diagnóstico: por qué vía lee el catálogo el worker que respondió (#67). */
export const CATALOG_SOURCE_HEADER = "X-Catalog-Source";

// Con forma de bucket y no solo "definido": una variable de texto llamada CATALOG creada
// por error en el dashboard no debe convertir cada ficha en un 502.
function catalogBucket(runtime: CatalogRuntime): CatalogBucket | null {
  const bucket = runtime?.env?.CATALOG as CatalogBucket | undefined;
  return typeof bucket?.get === "function" ? bucket : null;
}

/**
 * Vía por la que se lee el catálogo: el binding de R2 si existe, HTTP a feed.precioreal.mx
 * si no. Con binding nunca se cae a HTTP, ni siquiera ante un error: el objetivo de #67 es
 * que las páginas SSR no dependan de las reglas de seguridad de la zona, y un respaldo
 * silencioso escondería un binding roto hasta el siguiente bloqueo.
 */
export function catalogSource(runtime: CatalogRuntime): CatalogSource {
  return catalogBucket(runtime) ? "r2" : "http";
}

type Lectura<T = unknown> =
  { estado: "ok"; data: T } | { estado: "ausente" } | { estado: "error" };

// Lo común entre un objeto de R2 y una respuesta HTTP: leerlo como JSON o entregar su cuerpo.
type Objeto = { json(): Promise<unknown>; body: ReadableStream | null };

const comoJson = (o: Objeto): Promise<unknown> => o.json();

// El binding no acepta AbortSignal: el mismo límite que la vía HTTP se impone con una
// carrera, y cubre también la lectura del cuerpo.
async function conLimite<T>(promesa: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limite = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("timeout")), ms);
  });
  try {
    return await Promise.race([promesa, limite]);
  } finally {
    clearTimeout(timer);
  }
}

async function leerPorBinding<T>(
  bucket: CatalogBucket,
  key: string,
  extraer: (o: Objeto) => T | Promise<T>,
): Promise<Lectura<T>> {
  try {
    return await conLimite(
      (async (): Promise<Lectura<T>> => {
        const objeto = await bucket.get(key);
        if (objeto === null) return { estado: "ausente" };
        return { estado: "ok", data: await extraer(objeto) };
      })(),
      UPSTREAM_TIMEOUT_MS,
    );
  } catch (err) {
    // Solo el mensaje del error: un binding mal enlazado se ve en la consola del worker
    // en vez de parecer un fallo cualquiera del catálogo.
    console.error(
      JSON.stringify({
        t: "catalog_error",
        via: "r2",
        error: err instanceof Error ? err.message : String(err),
      }),
    );
    return { estado: "error" };
  }
}

async function leerPorHttp<T>(
  key: string,
  extraer: (o: Objeto) => T | Promise<T>,
): Promise<Lectura<T>> {
  try {
    const ruta = key.split("/").map(encodeURIComponent).join("/");
    const res = await fetch(`${FEED_BASE}/${ruta}`, {
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (res.status === 404) return { estado: "ausente" };
    if (!res.ok) return { estado: "error" };
    return { estado: "ok", data: await extraer(res) };
  } catch {
    return { estado: "error" };
  }
}

/**
 * Lee un objeto del catálogo por su clave de R2, que es también la ruta del feed sin
 * codificar (specs/contracts/catalog.md). No lanza.
 */
function leerCatalogo<T>(
  runtime: CatalogRuntime,
  key: string,
  extraer: (o: Objeto) => T | Promise<T>,
): Promise<Lectura<T>> {
  const bucket = catalogBucket(runtime);
  return bucket
    ? leerPorBinding(bucket, key, extraer)
    : leerPorHttp(key, extraer);
}

export type FetchProductResult =
  | { ok: true; product: CatalogProduct }
  | { ok: false; reason: "not_found" | "invalid_route" | "upstream_error" };

/**
 * Valida los campos que la página realmente consume. No es una validación completa del
 * contrato —los strings de precio y fecha no se comprueban parseables, eso exigiría una
 * librería de esquemas (issue #6)— pero sí cubre todo lo que produciría basura visible bajo
 * un 200: sin `max_90d` las coordenadas del SVG salen NaN y la gráfica queda vacía; sin `sku`,
 * `site` u `obs` la cabecera imprime "undefined" (CR PR #7, H3 y ronda 4).
 */
function hasExpectedShape(value: unknown): value is CatalogProduct {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  const current = v.current as Record<string, unknown> | undefined;

  const baseOk =
    typeof v.sku === "string" &&
    typeof v.site === "string" &&
    typeof v.name === "string" &&
    typeof v.url === "string" &&
    typeof v.obs === "number" &&
    typeof v.window_days === "number" &&
    Array.isArray(v.series) &&
    v.series.every(
      (pt) =>
        Array.isArray(pt) &&
        typeof pt[0] === "string" &&
        typeof pt[1] === "string",
    ) &&
    typeof current?.price === "string" &&
    typeof current?.since === "string" &&
    typeof current?.available === "boolean" &&
    (v.is_from_price === undefined || typeof v.is_from_price === "boolean") &&
    (v.first_seen_at === undefined || typeof v.first_seen_at === "string") &&
    (v.status === undefined ||
      v.status === "ok" ||
      v.status === "insufficient_history");
  if (!baseOk) return false;

  // Ausentes o strings, nunca otra cosa: el contrato dice que el productor no las emite con
  // este estado, pero la guarda existe justamente para no confiar en eso. Un número truthy
  // pasaría a la ficha y de ahí al SVG (CR PR #10, H4 y Copilot).
  const optionalString = (x: unknown) =>
    x === undefined || typeof x === "string";
  if (v.status === "insufficient_history") {
    return (
      optionalString(v.typical_90d) &&
      optionalString(v.min_90d) &&
      optionalString(v.max_90d)
    );
  }
  return (
    typeof v.typical_90d === "string" &&
    typeof v.min_90d === "string" &&
    typeof v.max_90d === "string"
  );
}

/**
 * Trae la ficha de un producto desde R2. No lanza. Tres casos de fallo, cada uno con su
 * mensaje: `invalid_route` (tienda o sku que no pueden existir — información local, no hace
 * falta preguntarle a R2), `not_found` (la clave no existe: null del binding o 404 del feed)
 * y `upstream_error` (binding o red, 5xx, JSON inválido o forma inesperada).
 *
 * `runtime` es `locals.runtime`: con el binding `CATALOG` se lee por R2; sin él, por HTTP.
 */
export async function fetchProduct(
  tienda: string,
  sku: string,
  runtime?: CatalogRuntime,
): Promise<FetchProductResult> {
  if (!TIENDAS_VALIDAS.has(tienda) || !SKU_RE.test(sku)) {
    return { ok: false, reason: "invalid_route" };
  }
  const lectura = await leerCatalogo(
    runtime,
    `${tienda}/products/${sku}.json`,
    comoJson,
  );
  if (lectura.estado === "ausente") {
    return { ok: false, reason: "not_found" };
  }
  if (lectura.estado === "error" || !hasExpectedShape(lectura.data)) {
    return { ok: false, reason: "upstream_error" };
  }
  return { ok: true, product: lectura.data };
}

const esObjeto = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Número de sitemap: de 1 a 9999, sin ceros a la izquierda. */
export const SITEMAP_N_RE = /^[1-9]\d{0,3}$/;

/** Archivo de sitemap publicado por el productor. */
export type SitemapFile = { n: number; lastmod: string | null };

/**
 * Lista de sitemaps de una tienda, o null si no se pudo leer. Una lista vacía o con una
 * entrada ilegible también es null: anunciar menos sitemaps de los que hay le dice a Google
 * que esas fichas dejaron de existir.
 */
export async function fetchSitemapFiles(
  tienda: string,
  runtime?: CatalogRuntime,
): Promise<SitemapFile[] | null> {
  const lectura = await leerCatalogo(
    runtime,
    `${tienda}/sitemap/files.json`,
    comoJson,
  );
  if (lectura.estado !== "ok" || !esObjeto(lectura.data)) return null;
  const { files } = lectura.data;
  if (!Array.isArray(files) || files.length === 0) return null;

  const salida: SitemapFile[] = [];
  for (const f of files as unknown[]) {
    // Mismo rango que acepta /sitemap/{tienda}/{n}.xml: anunciar otro sería un 404 seguro.
    if (
      !esObjeto(f) ||
      typeof f.n !== "number" ||
      !SITEMAP_N_RE.test(String(f.n))
    )
      return null;
    const { lastmod } = f;
    salida.push({
      n: f.n,
      lastmod:
        typeof lastmod === "string" && !Number.isNaN(Date.parse(lastmod))
          ? new Date(lastmod).toISOString()
          : null,
    });
  }
  return salida;
}

/**
 * Cuerpo de un sitemap, sin leerlo: pesa ~4 MB y pasarlo tal cual no gasta CPU del worker.
 * El límite de tiempo cubre hasta que R2 responde, no la descarga.
 */
export function fetchSitemapXml(
  tienda: string,
  n: number,
  runtime?: CatalogRuntime,
): Promise<Lectura<ReadableStream | null>> {
  return leerCatalogo(runtime, `${tienda}/sitemap/${n}.xml`, (o) => o.body);
}

export type ResolveUrlResult =
  | { ok: true; sku: string }
  | { ok: false; reason: "not_found" | "upstream_error" };

// El productor reparte los enlaces en 256 archivos según el primer byte del SHA-256 de la
// clave (`parte_de` en price-crawler-saas/src/exports/web_artifacts.py). Cambiarlo exige
// cambiar los dos repos.
async function parteDe(clave: string): Promise<string> {
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(clave),
  );
  return new Uint8Array(hash)[0].toString(16).padStart(2, "0");
}

/**
 * Encuentra la ficha del enlace que pegó el usuario leyendo solo la parte del mapa que le
 * toca (~24 KB). Antes recorría el índice completo de la tienda, 21 MB, y ese costo rebasaba
 * el tope de CPU del plan Free (#83, #86).
 *
 * Devuelve la clave de la ficha (slug), no el sku: para los skus con espacios o caracteres
 * sustituidos son distintos (#13).
 */
export async function resolveProductUrl(
  tienda: string,
  normalizedUrl: string,
  runtime?: CatalogRuntime,
): Promise<ResolveUrlResult> {
  if (!TIENDAS_VALIDAS.has(tienda)) {
    return { ok: false, reason: "not_found" };
  }
  const lectura = await leerCatalogo(
    runtime,
    `${tienda}/urls/${await parteDe(normalizedUrl)}.json`,
    comoJson,
  );
  // Las 256 partes existen siempre, aunque estén vacías: si falta una, algo falló y no se
  // puede afirmar que el producto no existe.
  if (
    lectura.estado !== "ok" ||
    !esObjeto(lectura.data) ||
    lectura.data.version !== 1 ||
    !esObjeto(lectura.data.urls)
  ) {
    return { ok: false, reason: "upstream_error" };
  }

  const { urls } = lectura.data;
  // `hasOwn`: sin él, buscar "constructor" encontraría el método heredado.
  const slug = Object.hasOwn(urls, normalizedUrl) ? urls[normalizedUrl] : null;
  return typeof slug === "string" && SKU_RE.test(slug)
    ? { ok: true, sku: slug }
    : { ok: false, reason: "not_found" };
}
