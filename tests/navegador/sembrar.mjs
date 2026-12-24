// Llena un R2 local con el catálogo de muestra que usan las pruebas con navegador (#88).
// Escribe siempre en .wrangler/navegador: `remoteBindings: false` impide tocar un bucket real.
import { createHash } from "node:crypto";
import { readFileSync, rmSync } from "node:fs";
import { getPlatformProxy } from "wrangler";

export const ESTADO = ".wrangler/navegador";

const ficha = JSON.parse(readFileSync("tests/fixtures/kpm-610b.json", "utf8"));
const lastmod = new Date(ficha.current.since).toISOString();
const clave = ficha.url.replace(/^https:\/\/(www\.)?/, "").replace(/\/+$/, "");
const parteDe = (s) => createHash("sha256").update(s).digest("hex").slice(0, 2);

const objetos = {
  "products/KPM-610B.json": JSON.stringify(ficha),
  "products/index.json": JSON.stringify({
    generated_at: ficha.generated_at,
    site: ficha.site,
    window_days: ficha.window_days,
    count: 1,
    products: [{ ...ficha, series: undefined, ...ficha.current }],
  }),
  "sitemap/files.json": JSON.stringify({
    version: 1,
    files: [{ n: 1, urls: 1, lastmod }],
  }),
  "sitemap/1.xml": `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>https://precioreal.mx/cyberpuerta/${ficha.slug}</loc>
    <lastmod>${lastmod}</lastmod>
  </url>
</urlset>
`,
};
for (let i = 0; i < 256; i++) {
  const parte = i.toString(16).padStart(2, "0");
  const urls = parteDe(clave) === parte ? { [clave]: ficha.slug } : {};
  objetos[`urls/${parte}.json`] = JSON.stringify({ version: 1, urls });
}

rmSync(ESTADO, { recursive: true, force: true });
const { env, dispose } = await getPlatformProxy({
  persist: { path: `${ESTADO}/v3` },
  remoteBindings: false,
});
for (const [ruta, cuerpo] of Object.entries(objetos)) {
  await env.CATALOG.put(`cyberpuerta/${ruta}`, cuerpo);
}
await dispose();
console.log(`Catálogo de muestra: ${Object.keys(objetos).length} objetos`);
