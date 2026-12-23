/** Plandan doğrudan stok ekleme ve envanterde olup plana sayılmayan kayıt (SPEC §5.4). */
import { expect, test } from "@playwright/test";
import * as schema from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { openDb, waitForHydration } from "./helpers";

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

test("yanlış öneri gizlenir, geri alınır; gizlenince yenilemeden sonra da çıkmaz", async ({ page }) => {
  // Haneye özel kalemdeki kayıt (fişten açılmış gibi)
  await page.goto("/envanter/yeni?kalem=sabun&miktar=1");
  await page.getByTestId("lot-save").click();
  await page.waitForURL(/\/envanter\/[0-9a-f-]{36}/);
  const lotId = page.url().match(/[0-9a-f-]{36}/)![0];
  const { pool, db } = openDb();
  try {
    const [{ householdId }] = await db.select({ householdId: schema.lot.householdId }).from(schema.lot).where(eq(schema.lot.id, lotId));
    const [own] = await db.insert(schema.catalogItem).values({ householdId, slug: "h-klor-tableti", name: "Klor tableti", category: "Su", unit: "adet" }).returning();
    await db.update(schema.lot).set({ catalogItemId: own.id }).where(eq(schema.lot.id, lotId));
  } finally {
    await pool.end();
  }

  await page.goto("/plan");
  const card = page.getByTestId("plan-uncounted");
  const row = card.getByTestId("uncounted-row").filter({ hasText: "Klor tableti" });
  await card.locator("summary").click();
  const hide = row.getByRole("button", { name: "Öneriyi gizle" });
  await waitForHydration(hide);
  await hide.click();
  await expect(row).toHaveCount(0);
  await page.getByRole("button", { name: "Geri al" }).click();
  await expect(row).toHaveCount(1);
  if (!(await hide.isVisible())) await card.locator("summary").click();
  await hide.click();
  await expect(row).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId("plan-hero")).toBeVisible();
  await expect(row).toHaveCount(0);
});
