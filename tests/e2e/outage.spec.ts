/** Kesinti modu: alt menüden başlatma, adım işaretleme, bölümler ve bitirmeyi geri alma ("E2E Evi" ile). */
import { expect, test } from "@playwright/test";

test("kesinti: menüden başlar, işaret yenilemede kalır, bitirme geri alınır", async ({ page }) => {
  await page.goto("/pano");
  await page.getByRole("navigation", { name: "Ana menü" }).getByRole("link", { name: "Kesinti" }).click();
  await expect(page.getByRole("button", { name: "Birini seçin" })).toBeDisabled();
  await page.getByRole("button", { name: "Elektrik" }).click();
  await page.getByRole("button", { name: "Başlat" }).click();
  await expect(page.getByRole("heading", { name: "Elektrik kesik" })).toBeVisible();

  const step = page.getByRole("checkbox", { name: /Buzdolabını/ });
  await step.click();
  await expect(step).toBeChecked();
  await page.reload();
  await expect(step).toBeChecked();

  // Kesinti sürerken alt menünün yerini bölümler ve 112 alır
  await expect(page.getByRole("navigation", { name: "Ana menü" })).toBeHidden();
  const bar = page.getByRole("navigation", { name: "Kesinti bölümleri" });
  await expect(bar.getByRole("link", { name: "112 ara" })).toHaveAttribute("href", "tel:112");
  await bar.getByRole("button", { name: "Numaralar" }).click();
  await expect(page.getByRole("link", { name: /Elektrik arıza/ })).toBeVisible();
  await expect(step).toBeHidden();

  await page.getByRole("button", { name: "Kesinti bitti" }).click();
  await expect(page.getByRole("heading", { name: "Ne kesildi?" })).toBeVisible();
  await page.getByRole("button", { name: "Geri al" }).click();
  await expect(page.getByRole("heading", { name: "Elektrik kesik" })).toBeVisible();
  await page.getByRole("link", { name: "Panoya dön" }).click();
  await expect(page).toHaveURL(/\/pano/);
});
