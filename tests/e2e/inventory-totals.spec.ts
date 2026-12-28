/** Adetli kaydın toplam litresi, "Bir adet ne kadar?" ve taşırken yeni konum (SPEC §5.4). */
import { expect, test } from "@playwright/test";
import { and, eq, inArray } from "drizzle-orm";
import * as schema from "@/lib/db/schema";
import { openDb, waitForHydration } from "./helpers";

test("6 adet suyun litresi görünür, boyu girilince düzelir; taşırken yeni konum açılır", async ({ page }) => {
  test.setTimeout(90_000);
  const place = "Arka balkon rafı";
  await page.goto("/envanter/yeni?kalem=icme-suyu&miktar=6");
  await page.locator("#lot-unit").selectOption("adet");
  await page.getByTestId("lot-save").click();
  await page.waitForURL(/\/envanter\/[0-9a-f-]{36}/);
  const lotId = page.url().match(/[0-9a-f-]{36}/)![0];
  try {
    await expect(page.getByTestId("lot-total")).toHaveText(/≈\s30\sL/);
    const edit = page.getByTestId("unit-size-edit");
    await waitForHydration(edit);
    await edit.click();
    await page.getByRole("textbox", { name: "Bir adet ne kadar" }).fill("9");
    await expect(page.getByRole("dialog")).toContainText(/= 54\sL/);
    await page.getByTestId("unit-size-save").click();
    await expect(page.getByTestId("lot-total")).toHaveText(/^54\sL$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("İçme suyu");

    await page.getByRole("button", { name: "Taşı", exact: true }).click();
    await page.getByLabel("Yeni konum").selectOption({ label: "+ Yeni konum ekle…" });
    await expect(page.getByTestId("move-confirm")).toBeDisabled();
    await page.getByLabel("Konumun adı").fill(place);
    await page.getByRole("switch", { name: /Kışın ısıtılmıyor/ }).click();
    await page.getByTestId("move-confirm").click();
    await expect(page.getByTestId("move-drawer")).toHaveCount(0);
    await expect(page.getByRole("main")).toContainText(place);

    await page.goto("/envanter?gorunum=konum");
    const section = page.getByRole("region", { name: place });
    await expect(section.getByTestId("group-total")).toHaveText(/54\sL\siçme/);
    await expect(section.getByTestId("lot-row")).toHaveCount(1);
  } finally {
    // Hane bütün testlerde ortak: su, ürün ve konum geri alınır
    const { pool, db } = openDb();
    const [row] = await db.select().from(schema.lot).where(eq(schema.lot.id, lotId));
    await db.delete(schema.lot).where(eq(schema.lot.id, lotId));
    if (row?.productId) await db.delete(schema.product).where(and(eq(schema.product.id, row.productId), eq(schema.product.householdId, row.householdId)));
    const made = await db.select({ id: schema.location.id }).from(schema.location).where(and(eq(schema.location.householdId, row.householdId), eq(schema.location.name, place)));
    if (made.length) {
      const ids = made.map((l) => l.id);
      await db.delete(schema.check).where(inArray(schema.check.locationId, ids));
      await db.delete(schema.location).where(inArray(schema.location.id, ids));
    }
    await pool.end();
  }
});
