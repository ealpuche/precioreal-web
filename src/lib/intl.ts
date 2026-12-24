import { TZ } from "./tz";

/**
 * Formateadores Intl creados una sola vez por isolate.
 *
 * `toLocaleDateString` y `toLocaleString` con opciones construyen un formateador en cada
 * llamada, y construirlo cuesta muchísimo más que usarlo: con dos por punto de la serie, una
 * ficha de 290 puntos gastaba ~18 ms solo en eso (#81). Un formateador nuevo se agrega aquí.
 */
function fecha(opciones: Intl.DateTimeFormatOptions): (ms: number) => string {
  const formato = new Intl.DateTimeFormat("es-MX", opciones);
  // `format` lanza RangeError ante una fecha inválida y `toLocaleDateString` devolvía
  // "Invalid Date". El contrato acepta cualquier string como fecha (#6): sin esta guarda, una
  // fecha ilegible pasaría de mostrarse mal a tirar la ficha con un 500.
  return (ms) => (Number.isFinite(ms) ? formato.format(ms) : "Invalid Date");
}

/** "14 jun 2026", en hora de México. */
export const fechaConAnio = fecha({
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: TZ,
});

/** "14 jun", en hora de México. */
export const fechaSinAnio = fecha({
  day: "numeric",
  month: "short",
  timeZone: TZ,
});

/** "14/6/2026", en hora de México. */
export const fechaNumerica = fecha({ timeZone: TZ });

/** "jun", en UTC a propósito: ver `monthTicks`. */
export const mesUtc = fecha({ month: "short", timeZone: "UTC" });

const entero = new Intl.NumberFormat("es-MX");
const dosDecimales = new Intl.NumberFormat("es-MX", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** "1,234" */
export function numero(n: number): string {
  return entero.format(n);
}

/** "1,234.50" */
export function numeroConCentavos(n: number): string {
  return dosDecimales.format(n);
}
