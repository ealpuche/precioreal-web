import { describe, it, expect } from "vitest";
import type { CatalogSeriesPoint } from "../src/contracts/catalog";
import { buildChartPoints } from "../src/lib/chart-points";

describe("buildChartPoints", () => {
  it("proyecta cada punto y formatea fecha en hora de México y precio con centavos", () => {
    const series: CatalogSeriesPoint[] = [
      ["2026-06-14T18:00:00+00:00", "1234.50", true],
      // 03:00Z del día 2 todavía es día 1 en México.
      ["2026-07-02T03:00:00+00:00", "999.00", true],
    ];
    const puntos = buildChartPoints(
      series,
      (t) => t / 1000,
      (p) => p * 2,
    );
    expect(puntos).toEqual([
      {
        px: Date.parse(series[0][0]) / 1000,
        py: 2469,
        date: "14 jun 2026",
        price: "$1,234.50",
      },
      {
        px: Date.parse(series[1][0]) / 1000,
        py: 1998,
        date: "1 jul 2026",
        price: "$999.00",
      },
    ]);
  });

  it("no lanza ante una fecha ilegible: el contrato acepta cualquier string (#6)", () => {
    const [punto] = buildChartPoints(
      [["ayer", "100.00", true]],
      () => 0,
      () => 0,
    );
    expect(punto.date).toBe("Invalid Date");
  });
});
