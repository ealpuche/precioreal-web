import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import ficha from "./fixtures/kpm-610b.json";

// #67: con el binding de R2 `CATALOG` el catálogo se lee del bucket y no por HTTP a
// feed.precioreal.mx, que Bot Fight Mode bloqueó del 5 al 26 de octubre de 2026. Sin el
// binding (se crea a mano en el dashboard de Pages) todo sigue leyendo por HTTP.

const CLAVE_FICHA = "cyberpuerta/products/KPM-610B.json";

/**
 * Doble del binding de R2: guarda el texto de cada objeto, `get` resuelve a null si la
 * clave no existe y `json()` parsea el texto, como el R2ObjectBody real.
 */
function bucketFalso(objetos: Record<string, string>) {
  const get = vi.fn(async (key: string) =>
    Object.prototype.hasOwnProperty.call(objetos, key)
      ? { json: async () => JSON.parse(objetos[key]) as unknown }
      : null,
  );
  return { get };
}

const conBinding = (bucket: { get: unknown }) => ({ env: { CATALOG: bucket } });

describe("catálogo por binding de R2 (#67)", () => {
  const originalFetch = globalThis.fetch;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.resetModules();
    fetchMock = vi.fn().mockRejectedValue(new Error("no debe usarse la red"));
    globalThis.fetch = fetchMock as never;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe("fetchProduct", () => {
    it("lee la ficha por el binding, con la clave del productor, sin fetch al feed", async () => {
      const bucket = bucketFalso({ [CLAVE_FICHA]: JSON.stringify(ficha) });
      const { fetchProduct } = await import("../src/lib/catalog");

      const r = await fetchProduct(
        "cyberpuerta",
        "KPM-610B",
        conBinding(bucket),
      );

      expect(r).toEqual({ ok: true, product: ficha });
      expect(bucket.get).toHaveBeenCalledTimes(1);
      expect(bucket.get).toHaveBeenCalledWith(CLAVE_FICHA);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("objeto ausente en el bucket es not_found, sin caer a HTTP", async () => {
      const bucket = bucketFalso({});
      const { fetchProduct } = await import("../src/lib/catalog");

      const r = await fetchProduct(
        "cyberpuerta",
        "KPM-610B",
        conBinding(bucket),
      );

      expect(r).toEqual({ ok: false, reason: "not_found" });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("un error del binding es upstream_error, se registra y no cae a HTTP", async () => {
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      const bucket = {
        get: vi.fn().mockRejectedValue(new Error("R2 internal error")),
      };
      const { fetchProduct } = await import("../src/lib/catalog");

      const r = await fetchProduct(
        "cyberpuerta",
        "KPM-610B",
        conBinding(bucket),
      );

      expect(r).toEqual({ ok: false, reason: "upstream_error" });
      expect(fetchMock).not.toHaveBeenCalled();
      expect(errorSpy).toHaveBeenCalledWith(
        JSON.stringify({
          t: "catalog_error",
          via: "r2",
          error: "R2 internal error",
        }),
      );
    });

    it("un binding que lanza algo que no es Error también es upstream_error", async () => {
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      const bucket = {
        get: vi.fn(() => {
          throw "roto";
        }),
      };
      const { fetchProduct } = await import("../src/lib/catalog");

      const r = await fetchProduct(
        "cyberpuerta",
        "KPM-610B",
        conBinding(bucket),
      );

      expect(r).toEqual({ ok: false, reason: "upstream_error" });
      expect(errorSpy).toHaveBeenCalledWith(
        JSON.stringify({ t: "catalog_error", via: "r2", error: "roto" }),
      );
    });

    it("JSON inválido en el objeto es upstream_error", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const bucket = bucketFalso({ [CLAVE_FICHA]: "{esto no es json" });
      const { fetchProduct } = await import("../src/lib/catalog");

      const r = await fetchProduct(
        "cyberpuerta",
        "KPM-610B",
        conBinding(bucket),
      );

      expect(r).toEqual({ ok: false, reason: "upstream_error" });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("un objeto con forma inesperada es upstream_error, igual que por HTTP", async () => {
      const bucket = bucketFalso({ [CLAVE_FICHA]: '{"hola":"mundo"}' });
      const { fetchProduct } = await import("../src/lib/catalog");

      const r = await fetchProduct(
        "cyberpuerta",
        "KPM-610B",
        conBinding(bucket),
      );

      expect(r).toEqual({ ok: false, reason: "upstream_error" });
    });

    it("un binding que no responde corta a los 5 s con upstream_error", async () => {
      vi.useFakeTimers();
      vi.spyOn(console, "error").mockImplementation(() => {});
      const bucket = { get: vi.fn(() => new Promise<null>(() => {})) };
      const { fetchProduct } = await import("../src/lib/catalog");

      let resuelto: unknown = "pendiente";
      const pendiente = fetchProduct(
        "cyberpuerta",
        "KPM-610B",
        conBinding(bucket),
      ).then((r) => (resuelto = r));

      await vi.advanceTimersByTimeAsync(4999);
      expect(resuelto).toBe("pendiente");
      await vi.advanceTimersByTimeAsync(1);
      await pendiente;
      expect(resuelto).toEqual({ ok: false, reason: "upstream_error" });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("una ruta inválida no toca el bucket", async () => {
      const bucket = bucketFalso({});
      const { fetchProduct } = await import("../src/lib/catalog");

      expect(await fetchProduct("wp-admin", "x", conBinding(bucket))).toEqual({
        ok: false,
        reason: "invalid_route",
      });
      expect(
        await fetchProduct("cyberpuerta", "a b/../x", conBinding(bucket)),
      ).toEqual({ ok: false, reason: "invalid_route" });
      expect(bucket.get).not.toHaveBeenCalled();
    });
  });

  describe("sin binding se lee por HTTP, como antes", () => {
    const feedResponde = () =>
      fetchMock.mockResolvedValue(
        new Response(JSON.stringify(ficha), { status: 200 }),
      );

    it.each([
      ["runtime ausente", undefined],
      ["runtime sin env", {}],
      ["env sin CATALOG", { env: {} }],
      [
        "CATALOG que no es un bucket",
        { env: { CATALOG: "precioreal-public" } },
      ],
    ])("%s", async (_caso, runtime) => {
      feedResponde();
      const { fetchProduct, catalogSource } =
        await import("../src/lib/catalog");

      const r = await fetchProduct("cyberpuerta", "KPM-610B", runtime as never);

      expect(r.ok).toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledWith(
        "https://feed.precioreal.mx/cyberpuerta/products/KPM-610B.json",
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
      expect(catalogSource(runtime as never)).toBe("http");
    });

    it("catalogSource dice r2 cuando el binding existe", async () => {
      const { catalogSource } = await import("../src/lib/catalog");
      expect(catalogSource(conBinding(bucketFalso({})))).toBe("r2");
    });
  });

  describe("rutas", () => {
    it("/ir/ lee la ficha por el binding en GET y en HEAD", async () => {
      const bucket = bucketFalso({ [CLAVE_FICHA]: JSON.stringify(ficha) });
      const { GET, HEAD } = await import("../src/pages/ir/[tienda]/[slug]");
      const url = new URL("https://precioreal.mx/ir/cyberpuerta/KPM-610B");
      const contexto = {
        params: { tienda: "cyberpuerta", slug: "KPM-610B" },
        url,
        // User agent de vista previa: se redirige sin contar el clic.
        request: new Request(url, { headers: { "user-agent": "TelegramBot" } }),
        locals: { runtime: conBinding(bucket) },
      } as never;

      const get = await GET(contexto);
      const head = await HEAD(contexto);

      expect(get.status).toBe(302);
      expect(get.headers.get("Location")).toBe(ficha.url);
      expect(head.headers.get("Location")).toBe(ficha.url);
      expect(bucket.get).toHaveBeenCalledTimes(2);
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });
});
