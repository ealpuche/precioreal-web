import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildSitemapIndex } from "../src/lib/sitemap";
import { GET as getIndice } from "../src/pages/sitemap.xml";
import { GET as getArchivo } from "../src/pages/sitemap/[tienda]/[n].xml";

// #86: el productor escribe los sitemaps; la web los entrega sin parsear el catálogo.

const LISTA = "cyberpuerta/sitemap/files.json";
const XML = "<urlset>tal cual</urlset>\n";
const site = new URL("https://precioreal.mx");

function localsCon(objetos: Record<string, string>) {
  const get = vi.fn(async (key: string) =>
    Object.hasOwn(objetos, key)
      ? {
          json: async () => JSON.parse(objetos[key]) as unknown,
          body: new Response(objetos[key]).body,
        }
      : null,
  );
  return { get, locals: { runtime: { env: { CATALOG: { get } } } } };
}

const lista = (files: unknown) => JSON.stringify({ version: 1, files });
const pedirIndice = async (locals?: unknown) =>
  await getIndice({ site, locals } as never);
const pedirArchivo = async (n: string, locals?: unknown, tienda?: string) =>
  await getArchivo({
    params: { tienda: tienda ?? "cyberpuerta", n },
    site,
    locals,
  } as never);

async function espera503(res: Response) {
  expect(res.status).toBe(503);
  expect(res.headers.get("Retry-After")).toBe("300");
  expect(res.headers.get("Cache-Control")).toBe("no-store");
  expect(await res.text()).not.toMatch(/<(urlset|sitemapindex)/);
}

describe("sitemaps", () => {
  const originalFetch = globalThis.fetch;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn().mockRejectedValue(new Error("no debe usarse la red"));
    globalThis.fetch = fetchMock as never;
  });
  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("buildSitemapIndex escribe loc y lastmod, y omite el lastmod ausente", () => {
    const xml = buildSitemapIndex("https://precioreal.mx", [
      { tienda: "cyberpuerta", n: 1, lastmod: "2026-09-09T12:00:00.000Z" },
      { tienda: "cyberpuerta", n: 2, lastmod: null },
    ]);
    expect(xml).toContain(
      "<loc>https://precioreal.mx/sitemap/cyberpuerta/2.xml</loc>",
    );
    expect(xml.match(/<lastmod>/g)).toHaveLength(1);
  });

  describe("/sitemap.xml", () => {
    it("lista los archivos que publicó el productor leyendo solo files.json", async () => {
      const { get, locals } = localsCon({
        [LISTA]: lista([
          { n: 1, urls: 50000, lastmod: "2026-12-24T19:00:00.000Z" },
          { n: 2, urls: 3, lastmod: "2026-12-23T19:00:00.000Z" },
        ]),
      });
      const res = await pedirIndice(locals);

      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Type")).toBe(
        "application/xml; charset=utf-8",
      );
      expect(res.headers.get("Cache-Control")).toBe("public, max-age=14400");
      expect(res.headers.get("X-Catalog-Source")).toBe("r2");
      const xml = await res.text();
      expect(xml).toContain("/sitemap/cyberpuerta/1.xml</loc>");
      expect(xml).toContain("/sitemap/cyberpuerta/2.xml</loc>");
      expect(xml).toContain("<lastmod>2026-12-24T19:00:00.000Z</lastmod>");
      expect(get.mock.calls).toEqual([[LISTA]]);
    });

    it.each([
      ["ausente", {}],
      ["vacía", { [LISTA]: lista([]) }],
      ["sin files", { [LISTA]: '{"version":1}' }],
      ["null", { [LISTA]: "null" }],
      ["n inválido", { [LISTA]: lista([{ n: "1", urls: 1, lastmod: "x" }]) }],
      ["entrada null", { [LISTA]: lista([null]) }],
      ["n 0", { [LISTA]: lista([{ n: 0 }]) }],
      ["n negativo", { [LISTA]: lista([{ n: -1 }]) }],
      ["n que la ruta no acepta", { [LISTA]: lista([{ n: 10000 }]) }],
    ])("lista %s es 503, nunca un sitemap vacío", async (_caso, objetos) => {
      await espera503(await pedirIndice(localsCon(objetos).locals));
    });

    it("un lastmod en otro formato sale en ISO", async () => {
      const lastmod = "2026-12-24 19:00:00+00:00";
      const { locals } = localsCon({ [LISTA]: lista([{ n: 1, lastmod }]) });
      expect(await (await pedirIndice(locals)).text()).toContain(
        "<lastmod>2026-12-24T19:00:00.000Z</lastmod>",
      );
    });

    it.each([5, "x", null])(
      "un lastmod que no es fecha se omite: %s",
      async (lastmod) => {
        const { locals } = localsCon({ [LISTA]: lista([{ n: 1, lastmod }]) });
        const xml = await (await pedirIndice(locals)).text();
        expect(xml).toContain("1.xml</loc>");
        expect(xml).not.toContain("<lastmod>");
      },
    );
  });

  describe("/sitemap/{tienda}/{n}.xml", () => {
    it("entrega el archivo del productor byte por byte, sin parsearlo", async () => {
      const { get, locals } = localsCon({
        "cyberpuerta/sitemap/1.xml": XML,
      });
      const res = await pedirArchivo("1", locals);

      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Type")).toBe(
        "application/xml; charset=utf-8",
      );
      expect(res.headers.get("Cache-Control")).toBe("public, max-age=14400");
      expect(res.headers.get("X-Catalog-Source")).toBe("r2");
      expect(await res.text()).toBe(XML);
      expect(get.mock.calls).toEqual([["cyberpuerta/sitemap/1.xml"]]);
    });

    it("si falta el primero es 503: Google no debe darlo por borrado", async () => {
      await espera503(await pedirArchivo("1", localsCon({}).locals));
    });

    it("un número que no existe es 404", async () => {
      expect((await pedirArchivo("2", localsCon({}).locals)).status).toBe(404);
    });

    it("tienda o número inválidos son 404 sin leer nada", async () => {
      const { get, locals } = localsCon({});
      for (const n of ["0", "abc", "-1", "01"]) {
        expect((await pedirArchivo(n, locals)).status).toBe(404);
      }
      expect((await pedirArchivo("1", locals, "inventada")).status).toBe(404);
      expect(get).not.toHaveBeenCalled();
    });
  });

  it("con el binding fallando los dos responden 503, sin caer a HTTP", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const get = vi.fn().mockRejectedValue(new Error("caído"));
    const locals = { runtime: { env: { CATALOG: { get } } } };
    await espera503(await pedirIndice(locals));
    await espera503(await pedirArchivo("1", locals));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sin binding los dos leen por HTTP y la cabecera lo dice", async () => {
    fetchMock.mockImplementation(async (url: string) =>
      url.endsWith("files.json")
        ? new Response(lista([{ n: 1, urls: 1, lastmod: "2026-12-24" }]))
        : new Response(XML),
    );
    const indice = await pedirIndice();
    const archivo = await pedirArchivo("1");

    expect(indice.status).toBe(200);
    expect(await archivo.text()).toBe(XML);
    for (const res of [indice, archivo]) {
      expect(res.headers.get("X-Catalog-Source")).toBe("http");
    }
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual([
      "https://feed.precioreal.mx/cyberpuerta/sitemap/files.json",
      "https://feed.precioreal.mx/cyberpuerta/sitemap/1.xml",
    ]);
  });

  it("por HTTP un error del feed también es 503", async () => {
    fetchMock.mockResolvedValue(new Response("bloqueado", { status: 403 }));
    await espera503(await pedirIndice());
    await espera503(await pedirArchivo("1"));
  });
});
