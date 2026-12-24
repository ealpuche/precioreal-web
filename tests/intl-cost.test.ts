import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  CatalogProduct,
  CatalogSeriesPoint,
} from "../src/contracts/catalog";
import { buildChartPoints } from "../src/lib/chart-points";
import { monthTicks } from "../src/lib/chart-ticks";
import { buildVerdict } from "../src/lib/format";
import { buildChartStamp } from "../src/lib/freshness";
import { formatDayYear, historySentences } from "../src/lib/history";
import fixture from "./fixtures/kpm-610b.json";

/**
 * `toLocaleDateString` y `toLocaleString` con opciones construyen un formateador Intl en cada
 * llamada. En la ficha eso ocurría dos veces por punto de la serie, y la CPU por petición
 * crecía con el historial. Esta prueba fija el mecanismo (cero llamadas), no milisegundos.
 */
const product = fixture as unknown as CatalogProduct;
const serie: CatalogSeriesPoint[] = Array.from({ length: 300 }, (_, i) => [
  new Date(Date.UTC(2026, 0, 1 + i)).toISOString(),
  "1234.50",
  true,
]);

afterEach(() => {
  vi.restoreAllMocks();
});

const casos: Array<[string, () => unknown]> = [
  [
    "puntos de la gráfica",
    () =>
      buildChartPoints(
        serie,
        (t) => t,
        (p) => p,
      ),
  ],
  [
    "marcas de mes",
    () => monthTicks(Date.UTC(2026, 0, 1), Date.UTC(2026, 11, 31)),
  ],
  ["marca de actualización", () => buildChartStamp("2026-10-20T00:00:00Z")],
  ["frases del historial", () => historySentences(product)],
  ["fechas de la tabla de cambios", () => formatDayYear(Date.UTC(2026, 5, 1))],
  [
    "veredicto de un producto agotado",
    () =>
      buildVerdict({
        ...product,
        current: { ...product.current, available: false },
      }),
  ],
];

describe("la ficha no construye formateadores Intl por llamada", () => {
  it.each(casos)("%s", (_nombre, correr) => {
    const fechas = vi.spyOn(Date.prototype, "toLocaleDateString");
    const numeros = vi.spyOn(Number.prototype, "toLocaleString");
    correr();
    expect(fechas).not.toHaveBeenCalled();
    expect(numeros).not.toHaveBeenCalled();
  });
});

describe("fechas ilegibles", () => {
  it("el veredicto de un agotado con `since` ilegible no lanza", () => {
    const v = buildVerdict({
      ...product,
      current: { ...product.current, available: false, since: "ayer" },
    });
    expect(v.detail).toContain("Invalid Date");
  });
});
