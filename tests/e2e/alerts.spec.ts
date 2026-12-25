/** Uyarılar: stok eklenince eksik uyarısı kapanır, kalanlar topluca kapatılır (SPEC §7.2) — "E2E Evi" ile. */
import { expect, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import * as schema from "@/lib/db/schema";
import { openDb, waitForHydration } from "./helpers";

test("eve eklenen ürünün eksik uyarıları kapanır; hepsi birlikte görülür ve geri alınır", async ({ page }) => {
  const kit = page.getByTestId("alert-item").filter({ hasText: "İlk yardım çantası" });
  await page.goto("/uyarilar");
  await expect(kit).toHaveCount(2);

  await page.goto("/envanter/yeni?kalem=ilk-yardim-cantasi&miktar=1");
  await page.getByTestId("lot-save").click();
  await page.waitForURL(/\/envanter\/[0-9a-f-]{36}/);
  const lotId = page.url().match(/[0-9a-f-]{36}/)![0];
  try {
    await page.goto("/uyarilar");
    await expect(kit).toHaveCount(1);
    await expect(kit).toContainText("Acil çantaya koyun: İlk yardım çantası");
    await kit.getByRole("link", { name: "Plana git" }).click();
    await expect(page.getByRole("heading", { name: "Plan ve öneriler" })).toBeVisible();
    const category = page.getByTestId("plan-category").filter({ hasText: "Sağlık" });
    await category.locator("summary").first().click();
    await expect(category.getByTestId("target-row").filter({ hasText: "İlk yardım çantası" })).toContainText("evde var");

    await page.goto("/uyarilar");
    const all = page.getByTestId("ack-all");
    await waitForHydration(all);
    const before = await page.getByTestId("alert-item").count();
    await all.click();
    await expect(page.getByText("Açık uyarı yok.")).toBeVisible();
    await page.getByRole("button", { name: "Geri al" }).click();
    await expect(page.getByTestId("alert-item")).toHaveCount(before);
  } finally {
    const { pool, db } = openDb();
    await db.delete(schema.lot).where(eq(schema.lot.id, lotId));
    await pool.end();
  }
});
