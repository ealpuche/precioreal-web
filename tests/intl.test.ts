import { describe, expect, it } from "vitest";
import {
  fechaConAnio,
  fechaNumerica,
  fechaSinAnio,
  mesUtc,
  numero,
  numeroConCentavos,
} from "../src/lib/intl";

const MX = "America/Mexico_City";
// Incluye 03:00Z: en México todavía es el día anterior, y a fin de mes, el mes anterior.
const instantes = [
  "2026-06-14T18:00:00Z",
  "2026-07-02T03:00:00Z",
  "2026-12-01T03:00:00Z",
].map((iso) => Date.parse(iso));

const pares: Array<
  [string, (ms: number) => string, Intl.DateTimeFormatOptions]
> = [
  [
    "fechaConAnio",
    fechaConAnio,
    { day: "numeric", month: "short", year: "numeric", timeZone: MX },
  ],
  [
    "fechaSinAnio",
    fechaSinAnio,
    { day: "numeric", month: "short", timeZone: MX },
  ],
  ["fechaNumerica", fechaNumerica, { timeZone: MX }],
  ["mesUtc", mesUtc, { month: "short", timeZone: "UTC" }],
];

describe("formateadores compartidos", () => {
  it.each(pares)(
    "%s da lo mismo que toLocaleDateString, también si la fecha es ilegible",
    (_nombre, formato, opciones) => {
      for (const ms of [...instantes, Number.NaN]) {
        expect(formato(ms)).toBe(
          new Date(ms).toLocaleDateString("es-MX", opciones),
        );
      }
    },
  );

  it("numero y numeroConCentavos dan lo mismo que toLocaleString", () => {
    for (const n of [0, 999, 1234, 1234567, Number.NaN]) {
      expect(numero(n)).toBe(n.toLocaleString("es-MX"));
      expect(numeroConCentavos(n)).toBe(
        n.toLocaleString("es-MX", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }),
      );
    }
  });
});
