export const prerender = false;

import type { APIRoute } from "astro";
import {
  CATALOG_SOURCE_HEADER,
  SITEMAP_N_RE,
  catalogSource,
  fetchSitemapXml,
  type CatalogRuntime,
} from "../../../lib/catalog";
import {
  TIENDAS_SITEMAP,
  respuesta503,
  respuestaXml,
} from "../../../lib/sitemap";

// La cabecera va en toda respuesta, también en el 503: dice por qué vía leyó el catálogo el
// worker que respondió (#67).
export const GET: APIRoute = async (context) => {
  const runtime = context.locals?.runtime;
  const res = await responder(context.params, runtime);
  res.headers.set(CATALOG_SOURCE_HEADER, catalogSource(runtime));
  return res;
};

const noEncontrado = () => new Response("No encontrado", { status: 404 });

async function responder(
  { tienda, n }: Record<string, string | undefined>,
  runtime: CatalogRuntime,
): Promise<Response> {
  if (typeof tienda !== "string" || !TIENDAS_SITEMAP.includes(tienda)) {
    return noEncontrado();
  }
  if (typeof n !== "string" || !SITEMAP_N_RE.test(n)) {
    return noEncontrado();
  }

  const lectura = await fetchSitemapXml(tienda, Number(n), runtime);
  if (lectura.estado === "ok") return respuestaXml(lectura.data);
  // Toda tienda publicada tiene al menos el primero: si falta, falló la publicación. Un 404
  // le diría a Google que lo borramos.
  if (lectura.estado === "ausente" && n !== "1") return noEncontrado();
  return respuesta503();
}
