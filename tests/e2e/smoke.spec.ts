/** Ana ekranlar açılıyor mu (mobil görünüm)? */
import { expect, test } from "@playwright/test";
import { waitForHydration } from "./helpers";

test("pano, plan ve liste açılır", async ({ page }) => {
  await page.goto("/pano");
  await expect(page.getByText("Hazırlık").first()).toBeVisible();

  await page.goto("/plan");
  // Satıra dokununca gerekçe açılır
  const row = page.getByTestId("plan-critical").getByTestId("target-row").first().getByRole("button").first();
  await waitForHydration(row);
  await row.click();
  await expect(page.getByTestId("target-reason").first()).toBeVisible();
  // Kategoriler kapalı gelir; filtreli bağlantıda (bildirim, e-posta) açık
  const category = page.getByTestId("plan-category").first();
  await expect(category).not.toHaveAttribute("open");
  await page.goto("/plan?goster=kritik");
  await expect(category).toHaveAttribute("open");

  await page.goto("/liste");
  await expect(page.getByRole("heading", { name: "Alışveriş listesi" })).toBeVisible();
});

test("manifest ve service worker sunulur", async ({ request }) => {
  const manifest = await request.get("/manifest.webmanifest");
  expect(manifest.ok()).toBeTruthy();
  const m = await manifest.json();
  expect(m.short_name).toBe("Kiler");
  // Ana ekran kısayolları: her birinin kendi simgesi var
  expect(m.shortcuts.map((x: { url: string }) => x.url)).toEqual(["/ara", "/tur", "/envanter/fis", "/kesinti", "/deprem", "/liste", "/envanter"]);
  for (const s of m.shortcuts as { icons: { src: string }[] }[]) {
    const icon = await request.get(s.icons[0].src);
    expect(icon.ok(), s.icons[0].src).toBeTruthy();
    expect(icon.headers()["content-type"]).toContain("image/png");
  }
  const sw = await request.get("/serwist/sw.js");
  expect(sw.ok()).toBeTruthy();
  expect(sw.headers()["content-type"]).toContain("javascript");
});
