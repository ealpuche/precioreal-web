import { expect, test, type Page } from "@playwright/test";
import ficha from "../fixtures/kpm-610b.json" with { type: "json" };

const RUTA = "/cyberpuerta/KPM-610B";

// Todo lo externo (analítica, fotos de la tienda) se corta: la prueba mide nuestro sitio.
test.beforeEach(async ({ context, baseURL }) => {
  await context.route(
    (url) => url.origin !== baseURL,
    (route) => route.abort(),
  );
});

async function buscar(page: Page, texto: string) {
  await page.goto("/buscar");
  await page.getByLabel("Código o enlace de Cyberpuerta").fill(texto);
  await page.getByRole("button", { name: "Ver historial" }).click();
}

for (const [caso, texto] of [
  ["un enlace", ficha.url],
  [
    "un enlace compartido con texto",
    `Mira esto ${ficha.url}?utm_source=whatsapp`,
  ],
  ["un código", ficha.sku],
]) {
  test(`buscar ${caso} lleva a la ficha`, async ({ page }) => {
    await buscar(page, texto);
    await expect(page).toHaveURL(RUTA);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(
      ficha.name,
    );
  });
}

test("buscar un enlace que no existe avisa", async ({ page }) => {
  await buscar(page, "https://www.cyberpuerta.mx/No/Existe.html");
  await expect(page.getByRole("alert")).toContainText("No encontramos");
});

test("la ficha dibuja la gráfica, sin errores ni scroll horizontal", async ({
  page,
}) => {
  const errores: string[] = [];
  page.on("pageerror", (e) => errores.push(e.message));
  const res = await page.goto(RUTA);

  expect(res?.status()).toBe(200);
  expect(res?.headers()["x-catalog-source"]).toBe("r2");
  const grafica = page.getByRole("img", { name: "Historial de precio" });
  await expect(grafica).toBeVisible();
  // La línea del precio, no solo el marco: con datos rotos el SVG sale vacío o con NaN.
  const trazos = await grafica
    .locator("path, polyline")
    .evaluateAll((els) =>
      els.map((e) => e.getAttribute("d") ?? e.getAttribute("points") ?? ""),
    );
  expect(trazos.some((t) => t.length > 50)).toBe(true);
  expect(trazos.join()).not.toContain("NaN");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  expect(errores).toEqual([]);
});

test("una ficha que no existe responde 404", async ({ page }) => {
  expect((await page.goto("/cyberpuerta/NO-EXISTE"))?.status()).toBe(404);
});

test("los sitemaps listan la ficha", async ({ request }) => {
  const indice = await request.get("/sitemap.xml");
  expect(indice.status()).toBe(200);
  expect(await indice.text()).toContain("/sitemap/cyberpuerta/1.xml</loc>");
  const archivo = await request.get("/sitemap/cyberpuerta/1.xml");
  expect(archivo.status()).toBe(200);
  expect(await archivo.text()).toContain(`${RUTA}</loc>`);
});
