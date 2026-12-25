/** Eksik ürün bilgisini internetten tamamlama (SPEC §5.24) — "E2E Evi" ile; arama yanıtı uydurmadır. */
import { expect, test } from "@playwright/test";
import { eq, inArray } from "drizzle-orm";
import * as schema from "@/lib/db/schema";
import { openDb, waitForHydration } from "./helpers";

const cand = (name: string, units: number, size: number, slug: string) => ({
  name, brand: "Örnek", units, kind: units > 1 ? "kutu" : "paket", size, sizeUnit: "g", kcalPer100: 200, price: null, url: `https://www.migros.com.tr/${slug}`,
});

test("kalorisi bilinmeyen gıdalar toplu tamamlanır, geri alınır; tek kayıt kendi sayfasından aranır", async ({ page }) => {
  const { pool, db } = openDb();
  const [home] = await db.select().from(schema.household).where(eq(schema.household.name, "E2E Evi"));
  const [item] = await db.select().from(schema.catalogItem).where(eq(schema.catalogItem.slug, "kuru-gida"));
  const lots = await db
    .insert(schema.lot)
    .values(["ORNEK DOLGU TON", "ORNEK DOLGU EZME 350 G", "ORNEK DOLGU YOK"].map((t, i) => ({ householdId: home.id, catalogItemId: item.id, quantity: i === 1 ? 700 : 1, unit: i === 1 ? "g" : "adet", dateType: "TETT" as const, note: `Fiş (Migros): ${t}` })))
    .returning();
  const lotOf = async (i: number) => (await db.select().from(schema.lot).where(eq(schema.lot.id, lots[i].id)))[0];
  try {
    const asked: string[][] = [];
    await page.route("**/api/fis-detay*", (route) => {
      const { lines } = route.request().postDataJSON() as { lines: { text: string }[] };
      asked.push(lines.map((l) => l.text));
      return route.fulfill({
        json: {
          failed: 0,
          results: lines.map(({ text }) =>
            text === "ORNEK DOLGU TON"
              ? { sure: true, candidates: [cand("dolgu ton balığı", 6, 75, "ton-p-1")] }
              : text.startsWith("ORNEK DOLGU EZME")
                ? { sure: false, candidates: [cand("dolgu sade ezme", 1, 350, "ezme-p-1"), cand("dolgu ballı ezme", 1, 350, "ezme-p-2"), cand("dolgu küçük ezme", 1, 180, "ezme-p-3")] }
                : { sure: false, candidates: [] },
          ),
        },
      });
    });
    await page.goto("/envanter");
    const card = page.getByTestId("fill-card");
    test.skip((await card.count()) === 0, "Yapay zekâ kapalı (ANTHROPIC_API_KEY yok).");
    await card.click();
    await page.waitForURL(/\/envanter\/tamamla$/);
    const search = page.getByTestId("fill-search");
    await waitForHydration(search);
    await search.click();

    const row = (text: string) => page.getByTestId("fill-row").filter({ hasText: text });
    await expect(row("dolgu ton balığı")).toContainText("6 × 75 g · kutusu 150 kcal");
    await expect(row("dolgu ton balığı")).toContainText("Stokta 1 adet → 6 kutu");
    await expect(row("dolgu ton balığı").getByRole("checkbox")).toBeChecked();
    // Kesin olmayan seçili gelmez; yazan boyutla çelişen (180 g) aday yoktur
    const paste = row("ORNEK DOLGU EZME");
    await expect(paste.getByRole("checkbox")).not.toBeChecked();
    await expect(paste.getByRole("option")).toHaveCount(2);
    await paste.getByRole("combobox").selectOption("1");
    await expect(paste.getByRole("checkbox")).toBeChecked();
    await expect(row("ORNEK DOLGU YOK")).toContainText("Bulunamadı");
    expect(asked.flat()).toEqual(expect.arrayContaining(["ORNEK DOLGU TON", "ORNEK DOLGU EZME 350 G", "ORNEK DOLGU YOK"]));

    await page.getByTestId("fill-save").click();
    const toast = page.locator("[data-sonner-toast]").filter({ hasText: "kayıt tamamlandı" });
    await expect(toast).toBeVisible();
    await expect(row("dolgu ton balığı")).toHaveCount(0);
    expect(await lotOf(0)).toMatchObject({ quantity: 6, unit: "kutu" });
    expect(await lotOf(1)).toMatchObject({ quantity: 700, unit: "g" });
    await toast.getByRole("button", { name: "Geri al" }).click();
    await expect(row("ORNEK DOLGU TON")).toBeVisible();
    expect(await lotOf(0)).toMatchObject({ quantity: 1, unit: "adet", productId: null });

    // Tek kayıt
    await page.goto(`/envanter/${lots[0].id}`);
    const prompt = page.getByTestId("link-prompt");
    await waitForHydration(prompt.getByTestId("fill-search"));
    await prompt.getByTestId("fill-search").click();
    await expect(prompt).toContainText("Örnek dolgu ton balığı");
    await prompt.getByTestId("fill-save").click();
    await expect(page.getByRole("heading", { level: 1, name: "Örnek dolgu ton balığı" })).toBeVisible();
    await expect(page.getByText("75 g · 150 kcal")).toBeVisible();
    await expect(prompt).toHaveCount(0);
  } finally {
    await db.delete(schema.lot).where(inArray(schema.lot.id, lots.map((l) => l.id)));
    await db.delete(schema.product).where(eq(schema.product.brand, "Örnek"));
    await pool.end();
  }
});
