import { describe, expect, it } from "vitest";
import type { CatalogSeriesPoint } from "../src/contracts/catalog";
import { recentChanges } from "../src/lib/history";
import { publicSeries, publicWindowStart } from "../src/lib/public-window";

const GENERADA = "2026-12-24T00:00:00Z";
// 90 días antes de GENERADA.
const INICIO = "2026-09-25T00:00:00.000Z";

const serie: CatalogSeriesPoint[] = [
  ["2026-03-02T10:00:00+00:00", "500.00", true],
  ["2026-08-01T10:00:00+00:00", "450.00", true],
  ["2026-10-10T10:00:00+00:00", "400.00", true],
  ["2026-12-01T10:00:00+00:00", "420.00", true],
];

describe("publicSeries", () => {
  it("no publica puntos anteriores a 90 días y arranca con el precio vigente", () => {
    expect(publicSeries(serie, GENERADA, true)).toEqual([
      [INICIO, "450.00", true],
      serie[2],
      serie[3],
    ]);
  });

  it("no deja ninguna fecha ni precio viejo salvo el vigente al inicio", () => {
    const texto = JSON.stringify(publicSeries(serie, GENERADA, true));
    expect(texto).not.toContain("2026-03");
    expect(texto).not.toContain("2026-08");
    expect(texto).not.toContain("500.00");
  });

  it("un disponible sin cambios en 90 días conserva su precio", () => {
    expect(publicSeries(serie.slice(0, 2), GENERADA, true)).toEqual([
      [INICIO, "450.00", true],
    ]);
  });

  it("un agotado sin puntos en la ventana queda vacío", () => {
    expect(publicSeries(serie.slice(0, 2), GENERADA, false)).toEqual([]);
  });

  it("un producto rastreado desde hace menos de 90 días sale igual", () => {
    expect(publicSeries(serie.slice(2), GENERADA, true)).toEqual(
      serie.slice(2),
    );
  });

  it("un punto justo en el borde se publica con su propia fecha", () => {
    const borde: CatalogSeriesPoint[] = [[INICIO, "90.00", true]];
    expect(publicSeries(borde, GENERADA, true)).toEqual(borde);
  });

  it("descarta fechas ilegibles: no se sabe si son anteriores a la ventana", () => {
    const con: CatalogSeriesPoint[] = [["ayer", "1.00", true], ...serie];
    expect(publicSeries(con, GENERADA, true)).toEqual(
      publicSeries(serie, GENERADA, true),
    );
  });

  it("sin generated_at legible usa el último punto; sin ninguna fecha, nada", () => {
    expect(publicWindowStart(serie, undefined)).toBe(
      Date.parse("2026-09-02T10:00:00Z"),
    );
    expect(publicWindowStart([], "ayer")).toBeNull();
    expect(publicSeries([["ayer", "1.00", true]], "ayer", true)).toEqual([]);
  });
});

describe("recentChanges con inicio de ventana", () => {
  it("solo devuelve cambios de la ventana y ninguno se rotula como el primero", () => {
    const cambios = recentChanges(serie, 8, Date.parse(INICIO));
    expect(cambios.map((c) => c.price)).toEqual([420, 400]);
    expect(cambios.map((c) => c.delta)).toEqual([20, -50]);
  });

  it("un producto nuevo conserva su primer precio", () => {
    const cambios = recentChanges(serie.slice(2), 8, Date.parse(INICIO));
    expect(cambios.at(-1)?.delta).toBeNull();
  });
});
