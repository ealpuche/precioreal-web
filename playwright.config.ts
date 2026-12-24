import { defineConfig } from "@playwright/test";

// Pruebas con navegador (#88): el sitio compilado, servido con el motor de Workers y un
// catálogo de muestra local. No tocan la red ni un bucket real.
const PUERTO = 8788;

export default defineConfig({
  testDir: "tests/navegador",
  testMatch: "**/*.spec.ts",
  forbidOnly: !!process.env.CI,
  // Sin reintentos: una prueba que a veces falla se corrige, no se repite hasta que pase.
  retries: 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    baseURL: `http://localhost:${PUERTO}`,
    // Chrome del sistema, que el runner de GitHub ya trae: no se descarga otro.
    channel: "chrome",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "escritorio", use: { viewport: { width: 1280, height: 900 } } },
    { name: "celular", use: { viewport: { width: 390, height: 844 } } },
  ],
  webServer: {
    command: `node tests/navegador/sembrar.mjs && wrangler pages dev dist --r2 CATALOG=precioreal-public-dev --persist-to .wrangler/navegador --port ${PUERTO} --compatibility-date 2026-09-01`,
    url: `http://localhost:${PUERTO}/`,
    timeout: 60_000,
  },
});
