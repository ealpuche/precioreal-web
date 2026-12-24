import type { CatalogSeriesPoint } from "../contracts/catalog";

/** Comportamiento actual: se publica la serie completa. El recorte llega en el siguiente commit (#84). */
export function publicWindowStart(
  _series: CatalogSeriesPoint[],
  _generatedAt: string | undefined,
): number | null {
  return null;
}

export function publicSeries(
  series: CatalogSeriesPoint[],
  _generatedAt: string | undefined,
  _available: boolean,
): CatalogSeriesPoint[] {
  return series;
}
