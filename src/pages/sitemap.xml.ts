export const prerender = false;

import type { APIRoute } from "astro";
import {
  CATALOG_SOURCE_HEADER,
  catalogSource,
  fetchSitemapFiles,
  type CatalogRuntime,
} from "../lib/catalog";
import {
  TIENDAS_SITEMAP,
  buildSitemapIndex,
  respuesta503,
  respuestaXml,
} from "../lib/sitemap";

// La cabecera va en toda respuesta, también en el 503: dice por qué vía leyó el catálogo el
// worker que respondió (#67).
export const GET: APIRoute = async (context) => {
  const runtime = context.locals?.runtime;
  const res = await responder(context.site, runtime);
  res.headers.set(CATALOG_SOURCE_HEADER, catalogSource(runtime));
  return res;
};

async function responder(
  site: URL | undefined,
  runtime: CatalogRuntime,
): Promise<Response> {
  const siteUrl = (site ?? new URL("https://precioreal.mx")).origin;
  const entradas: Array<{ tienda: string; n: number; lastmod: string | null }> =
    [];

  for (const tienda of TIENDAS_SITEMAP) {
    const files = await fetchSitemapFiles(tienda, runtime);
    if (files === null) return respuesta503();
    entradas.push(...files.map((f) => ({ tienda, ...f })));
  }

  return respuestaXml(buildSitemapIndex(siteUrl, entradas));
}
