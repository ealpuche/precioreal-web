export const TIENDAS_SITEMAP = ["cyberpuerta"];
// 4 h: el mismo `max-age` que el feed anuncia (medido 2026-09-09 sobre
// feed.precioreal.mx: `cache-control: public, max-age=14400`). El contrato no
// documenta la cabecera, así que el número se sostiene en esa medición, no en
// el contrato (CR PR #19, H4).
export const SITEMAP_MAX_AGE = 14400;
export const RETRY_AFTER_SEGUNDOS = 300;

export function respuesta503(): Response {
  return new Response("Sitemap no disponible.", {
    status: 503,
    headers: {
      "Retry-After": String(RETRY_AFTER_SEGUNDOS),
      "Cache-Control": "no-store",
      "Content-Type": "text/plain; charset=utf-8",
    },
  });
}

export function xmlEscape(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

export function respuestaXml(cuerpo: BodyInit | null): Response {
  return new Response(cuerpo, {
    status: 200,
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": `public, max-age=${SITEMAP_MAX_AGE}`,
    },
  });
}

export function buildSitemapIndex(
  siteUrl: string,
  entradas: Array<{ tienda: string; n: number; lastmod: string | null }>,
): string {
  let xml =
    '<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">';
  for (const e of entradas) {
    const loc = xmlEscape(
      new URL(`/sitemap/${e.tienda}/${e.n}.xml`, siteUrl).href,
    );
    xml += "\n  <sitemap>\n";
    xml += `    <loc>${loc}</loc>\n`;
    if (e.lastmod !== null) {
      xml += `    <lastmod>${xmlEscape(e.lastmod)}</lastmod>\n`;
    }
    xml += "  </sitemap>";
  }
  xml += "\n</sitemapindex>\n";
  return xml;
}
