/**
 * Uçtan uca testler (SPEC §9: tur modu ve içe aktarma, mobil görünüm).
 *
 *   pnpm test:e2e
 *
 * Yerelde çalışan geliştirme sunucusunu (http://localhost:3000) kullanır; yoksa başlatır. CI'da derlenmiş
 * uygulamayı (`pnpm start`) başlatır. Testler `e2e-…@example.com` adresli geçici kullanıcı ve hane oluşturur;
 * bitince siler.
 */
import { loadEnvConfig } from "@next/env";
import { defineConfig, devices } from "@playwright/test";

loadEnvConfig(process.cwd());

const PORT = Number(process.env.E2E_PORT ?? 3000);
const baseURL = process.env.E2E_BASE_URL ?? `http://localhost:${PORT}`;
export const STORAGE_STATE = "tests/e2e/.auth/user.json";

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : [["list"]],
  use: {
    baseURL,
    locale: "tr-TR",
    timezoneId: "Europe/Istanbul",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "setup", testMatch: /auth\.setup\.ts/, teardown: "cleanup" },
    { name: "cleanup", testMatch: /cleanup\.teardown\.ts/ },
    {
      name: "mobil",
      testMatch: /.*\.spec\.ts/,
      dependencies: ["setup"],
      use: { ...devices["Pixel 7"], storageState: STORAGE_STATE },
    },
  ],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: process.env.CI ? `pnpm start --port ${PORT}` : `pnpm dev --port ${PORT}`,
        url: `${baseURL}/giris`,
        reuseExistingServer: !process.env.CI,
        timeout: 180_000,
      },
});
