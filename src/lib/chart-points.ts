import type { CatalogSeriesPoint } from "../contracts/catalog";
import type { ChartPoint } from "./chart-hover";
import { fechaConAnio, numeroConCentavos } from "./intl";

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
    const t = Date.parse(d);
    const price = Number(p);
    return {
      px: x(t),
      py: y(price),
      date: fechaConAnio(t),
      price: `$${numeroConCentavos(price)}`,
    };
  });
}
