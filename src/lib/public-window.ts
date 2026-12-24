import type { CatalogSeriesPoint } from "../contracts/catalog";

/**
 * Días de historial que la ficha pública entrega. El historial anterior es el activo del
 * proyecto y no sale en el HTML (decisión de producto, #84). No es `window_days`: aquel
 * documenta la ventana de las estadísticas del productor y puede cambiar por su cuenta.
 */
export const DIAS_PUBLICOS = 90;

const DAY_MS = 86_400_000;

/**
 * Inicio de la ventana pública. La referencia es la última escritura de la ficha o su último
 * punto, igual que en la gráfica y las frases; nunca la hora de la visita. `null` si no hay
 * ninguna fecha legible.
 */
export function publicWindowStart(
  series: CatalogSeriesPoint[],
  generatedAt: string | undefined,
): number | null {
  const fechas = series.map(([d]) => Date.parse(d));
  fechas.push(Date.parse(generatedAt ?? ""));
  const ref = fechas
    .filter(Number.isFinite)
    .reduce((max, t) => Math.max(max, t), Number.NEGATIVE_INFINITY);
  return Number.isFinite(ref) ? ref - DIAS_PUBLICOS * DAY_MS : null;
}

/**
 * Los puntos de la serie que se pueden publicar.
 *
 * El último punto anterior a la ventana es el precio vigente al empezarla: se conserva, pero
 * con la fecha del inicio de la ventana y no con la suya. Sin él la gráfica empezaría en el
 * primer cambio, y un producto que no cambió en 90 días se quedaría sin gráfica. El productor
 * cuenta ese mismo nivel en `min_90d` y `max_90d`.
 *
 * Un producto agotado sin puntos en la ventana queda vacío: no hay precio vigente que mostrar.
 * Un punto con fecha ilegible se descarta: no se puede saber si es anterior a la ventana.
 */
export function publicSeries(
  series: CatalogSeriesPoint[],
  generatedAt: string | undefined,
  available: boolean,
): CatalogSeriesPoint[] {
  const start = publicWindowStart(series, generatedAt);
  if (start === null) return [];

  const dentro: CatalogSeriesPoint[] = [];
  let frontera: CatalogSeriesPoint | null = null;
  let fronteraMs = Number.NEGATIVE_INFINITY;
  for (const punto of series) {
    const t = Date.parse(punto[0]);
    if (!Number.isFinite(t)) continue;
    if (t >= start) {
      dentro.push(punto);
    } else if (t >= fronteraMs) {
      frontera = punto;
      fronteraMs = t;
    }
  }
  if (frontera === null || (dentro.length === 0 && !available)) return dentro;
  return [[new Date(start).toISOString(), frontera[1], frontera[2]], ...dentro];
}
