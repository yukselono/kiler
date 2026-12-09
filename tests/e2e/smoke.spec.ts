/** Ana ekranlar açılıyor mu (mobil görünüm)? */
import { expect, test } from "@playwright/test";

test("pano, plan ve liste açılır", async ({ page }) => {
  await page.goto("/pano");
  await expect(page.getByText("Hazırlık").first()).toBeVisible();

  await page.goto("/plan");
  await expect(page.getByTestId("target-row").first()).toBeVisible();
  // "neden?" açıklaması
  await page.getByTestId("target-row").first().getByRole("button", { name: "Neden?" }).click();
  await expect(page.getByTestId("target-reason").first()).toBeVisible();

  await page.goto("/liste");
  await expect(page.getByRole("heading", { name: "Alışveriş listesi" })).toBeVisible();
});

test("manifest ve service worker sunulur", async ({ request }) => {
  const manifest = await request.get("/manifest.webmanifest");
  expect(manifest.ok()).toBeTruthy();
  expect((await manifest.json()).short_name).toBe("Kiler");
  const sw = await request.get("/serwist/sw.js");
  expect(sw.ok()).toBeTruthy();
  expect(sw.headers()["content-type"]).toContain("javascript");
});
