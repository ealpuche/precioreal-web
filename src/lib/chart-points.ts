import type { CatalogSeriesPoint } from "../contracts/catalog";
import type { ChartPoint } from "./chart-hover";
import { TZ } from "./tz";

/**
 * Puntos para la interacción de hover, con fecha y precio ya formateados. Vive fuera de
 * PriceChart.astro para poder probarlo, y fuera de chart-hover.ts porque aquel módulo viaja al
 * navegador y este solo corre en el servidor.
 */
export function buildChartPoints(
  series: CatalogSeriesPoint[],
  x: (t: number) => number,
  y: (price: number) => number,
): ChartPoint[] {
  return series.map(([d, p]) => {
    const dt = new Date(d);
    const price = Number(p);
    return {
      px: x(dt.getTime()),
      py: y(price),
      date: dt.toLocaleDateString("es-MX", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: TZ,
      }),
      price: `$${price.toLocaleString("es-MX", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`,
    };
  });
}
