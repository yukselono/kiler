/** Plandan doğrudan stok ekleme ve envanterde olup plana sayılmayan kayıt (SPEC §5.4). */
import { expect, test } from "@playwright/test";
import { waitForHydration } from "./helpers";

test("plandaki kaleme stok eklenir; kg'a çevrilemeyen kayıt uyarıyla görünür ve düzeltilir", async ({ page }) => {
  test.setTimeout(90_000);
  // Hane bütün testlerde ortak: kalemin o anki stoğu ne olursa olsun bir artmalı
  await page.goto("/plan");
  const category = page.getByTestId("plan-category").filter({ hasText: "Sağlık" });
  const row = category.getByTestId("target-row").filter({ hasText: "Ateş düşürücü" });
  const toggle = row.getByRole("button").first();
  const stock = async () => Number((await toggle.innerText()).match(/([\d.,]+) \/ /)![1].replace(".", "").replace(",", "."));
  await category.locator("summary").first().click();
  await waitForHydration(toggle);
  const before = await stock();
  await toggle.click();
  // "Doktora sor" kalemi listeye eklenmez ama stoğa eklenebilir
  await expect(row.getByRole("button", { name: "Listeye ekle" })).toHaveCount(0);
  await row.getByRole("button", { name: "Stok ekle" }).click();
  await page.getByTestId("stock-save").click();
  await expect(page.getByTestId("stock-save")).toHaveCount(0);
  await expect.poll(stock).toBe(before + 1);

  await page.goto("/envanter/yeni?kalem=kedi-kumu&miktar=10");
  await page.locator("#lot-unit").selectOption("L");
  await page.getByTestId("lot-save").click();
  await page.waitForURL(/\/envanter\/[0-9a-f-]{36}/);
  await page.goto("/plan");
  const card = page.getByTestId("plan-uncounted");
  await card.locator("summary").click();
  const lot = card.getByTestId("uncounted-row").filter({ hasText: "kedi kumu" }).first();
  await expect(lot).toHaveAttribute("data-reason", "unit");
  await lot.getByRole("textbox").fill("50");
  await lot.getByRole("button", { name: "Kaydet" }).click();
  await expect(card.getByTestId("uncounted-row").filter({ hasText: "kedi kumu" })).toHaveCount(0);
});
