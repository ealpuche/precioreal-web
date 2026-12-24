import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resolveProductUrl } from "../src/lib/catalog";

// #86: el enlace se resuelve leyendo una de 256 partes del mapa que publica el productor, y
// no el índice completo de la tienda (~21 MB), que costaba más CPU que el tope del plan Free.

const URL_KPM = "cyberpuerta.mx/x/Klip-Xtreme-Soporte-KPM-610B.html";
const claveDeParte = (url: string) =>
  `cyberpuerta/urls/${createHash("sha256").update(url).digest("hex").slice(0, 2)}.json`;

function runtimeCon(objetos: Record<string, unknown>) {
  const get = vi.fn(async (key: string) =>
    Object.hasOwn(objetos, key) ? { json: async () => objetos[key] } : null,
  );
  return { get, runtime: { env: { CATALOG: { get } } } };
}

describe("resolveProductUrl", () => {
  const originalFetch = globalThis.fetch;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn().mockRejectedValue(new Error("no debe usarse la red"));
    globalThis.fetch = fetchMock as never;
  });
  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("lee solo la parte que le toca al enlace y devuelve la clave de la ficha", async () => {
    const { get, runtime } = runtimeCon({
      [claveDeParte(URL_KPM)]: { version: 1, urls: { [URL_KPM]: "KPM-610B" } },
    });

    expect(await resolveProductUrl("cyberpuerta", URL_KPM, runtime)).toEqual({
      ok: true,
      sku: "KPM-610B",
    });
    expect(get.mock.calls).toEqual([[claveDeParte(URL_KPM)]]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("un enlace que no está en su parte es not_found", async () => {
    const { runtime } = runtimeCon({
      [claveDeParte(URL_KPM)]: { version: 1, urls: {} },
    });
    expect(await resolveProductUrl("cyberpuerta", URL_KPM, runtime)).toEqual({
      ok: false,
      reason: "not_found",
    });
  });

  it("una parte ausente es upstream_error: las 256 existen siempre", async () => {
    const { runtime } = runtimeCon({});
    expect(await resolveProductUrl("cyberpuerta", URL_KPM, runtime)).toEqual({
      ok: false,
      reason: "upstream_error",
    });
  });

  it.each([
    ["sin urls", { version: 1 }],
    ["urls null", { version: 1, urls: null }],
    ["urls arreglo", { version: 1, urls: [] }],
    ["documento null", null],
    ["otra versión", { version: 2, urls: { [URL_KPM]: "KPM-610B" } }],
  ])(
    "una parte con forma inesperada es upstream_error: %s",
    async (_c, doc) => {
      const { runtime } = runtimeCon({ [claveDeParte(URL_KPM)]: doc });
      expect(await resolveProductUrl("cyberpuerta", URL_KPM, runtime)).toEqual({
        ok: false,
        reason: "upstream_error",
      });
    },
  );

  it.each([42, "", "con espacio", "../x"])(
    "una clave que no cabe en una ruta no redirige: %s",
    async (slug) => {
      const { runtime } = runtimeCon({
        [claveDeParte(URL_KPM)]: { version: 1, urls: { [URL_KPM]: slug } },
      });
      expect(await resolveProductUrl("cyberpuerta", URL_KPM, runtime)).toEqual({
        ok: false,
        reason: "not_found",
      });
    },
  );

  it("un nombre heredado de Object no cuenta como enlace encontrado", async () => {
    const { runtime } = runtimeCon({
      [claveDeParte("constructor")]: { version: 1, urls: {} },
    });
    expect(
      await resolveProductUrl("cyberpuerta", "constructor", runtime),
    ).toEqual({ ok: false, reason: "not_found" });
  });

  it("un fallo no se recuerda: el siguiente intento vuelve a leer", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const get = vi
      .fn()
      .mockRejectedValueOnce(new Error("R2 internal error"))
      .mockResolvedValue({
        json: async () => ({ version: 1, urls: { [URL_KPM]: "KPM-610B" } }),
      });
    const runtime = { env: { CATALOG: { get } } };

    expect(await resolveProductUrl("cyberpuerta", URL_KPM, runtime)).toEqual({
      ok: false,
      reason: "upstream_error",
    });
    expect((await resolveProductUrl("cyberpuerta", URL_KPM, runtime)).ok).toBe(
      true,
    );
  });

  it("una tienda no publicada es not_found sin leer nada", async () => {
    const { get, runtime } = runtimeCon({});
    expect(await resolveProductUrl("otra_tienda", "algo", runtime)).toEqual({
      ok: false,
      reason: "not_found",
    });
    expect(get).not.toHaveBeenCalled();
  });

  it("sin binding lee la misma parte por HTTP", async () => {
    fetchMock.mockResolvedValue(
      Response.json({ version: 1, urls: { [URL_KPM]: "KPM-610B" } }),
    );
    expect((await resolveProductUrl("cyberpuerta", URL_KPM)).ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      `https://feed.precioreal.mx/${claveDeParte(URL_KPM)}`,
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });
});
