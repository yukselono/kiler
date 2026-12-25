/** Ürün bağlantısından doldurma (SPEC §5.22) ve plandaki görev işareti (§5.3) — "E2E Evi" ile; sayfa okuma yanıtı uydurmadır. */
import { expect, type Page, test } from "@playwright/test";
import { eq, inArray } from "drizzle-orm";
import * as schema from "@/lib/db/schema";
import { openDb, waitForHydration } from "./helpers";

const PAGE = "https://www.migros.com.tr/ornek-hurma-ezmesi-285-g-p-1";
const product = {
  name: "E2E hurma ezmesi", brand: "Örnek", units: 1, kind: "kutu", size: 285, sizeUnit: "g", kcalPer100: 287, price: 264.95,
  url: PAGE, category: "Gıda", catalogItemId: null, foundOn: null,
};

async function mock(page: Page, over: Partial<Record<keyof typeof product, unknown>> = {}) {
  const asked: { url: string; haric: string | null }[] = [];
  await page.route("**/api/urun-baglantisi*", (route) => {
    asked.push(route.request().postDataJSON());
    return route.fulfill({ json: { product: { ...product, ...over } } });
  });
  return asked;
}

test("fişten belirsiz adla gelen kayıt bağlantıdan tamamlanır: ad, gram ve kalori yazılır", async ({ page }) => {
  const probe = await page.request.post("/api/urun-baglantisi", { data: { url: "http://localhost:3000/x" } });
  test.skip(probe.status() === 503, "Yapay zekâ kapalı (ANTHROPIC_API_KEY yok).");
  // Gerçek uç nokta: ürün sayfası olmayan adres yapay zekâya gitmeden reddedilir
  expect(probe.status()).toBe(400);

  const { pool, db } = openDb();
  const [home] = await db.select().from(schema.household).where(eq(schema.household.name, "E2E Evi"));
  const [item] = await db
    .insert(schema.catalogItem)
    .values({ householdId: home.id, slug: "e2e-gurme-urun", name: "E2E gurme ürün", category: "Gıda", unit: "adet", defaultPriority: "iyi", dateTypeDefault: "TETT", sort: 9999 })
    .returning();
  const [lot] = await db.insert(schema.lot).values({ householdId: home.id, catalogItemId: item.id, quantity: 1, unit: "adet", dateType: "TETT", note: "Fiş (Migros): ORNEK GURME SERISI" }).returning();
  try {
    const asked = await mock(page);
    await page.goto(`/envanter/${lot.id}`);
    await page.getByTestId("link-prompt").getByRole("link", { name: "Bağlantıdan tamamla" }).click();
    const box = page.getByTestId("link-fill");
    const input = box.getByRole("textbox", { name: "Ürün bağlantısı" });
    await waitForHydration(input);
    await input.fill("hurma ezmesi");
    await page.getByTestId("link-read").click();
    await expect(box).toContainText("Bu bir ürün sayfası bağlantısı değil");
    await input.fill(`Şuna bak: ${PAGE}?srsltid=AB_c`);
    await page.getByTestId("link-read").click();
    await expect(page.getByTestId("link-result")).toContainText("Örnek E2E hurma ezmesi");
    await expect(page.getByTestId("link-result")).toContainText("Kalem “E2E gurme ürün” yerine “E2E hurma ezmesi” oldu.");
    expect(asked).toEqual([{ url: PAGE, haric: item.id }]);

    await expect(page.getByLabel("Kalem", { exact: true })).toContainText("Yeni kalem: E2E hurma ezmesi (Gıda)");
    await expect(page.getByLabel("Paket kalorisi (kcal)")).toHaveValue("818");
    await expect(page.getByLabel("Miktar", { exact: true })).toHaveValue("1");
    await page.getByTestId("lot-save").click();
    await page.waitForURL(new RegExp(`/envanter/${lot.id}$`));
    await expect(page.getByRole("heading", { level: 1, name: "Örnek E2E hurma ezmesi" })).toBeVisible();
    await expect(page.getByText("285 g · 818 kcal")).toBeVisible();
    await expect(page.getByRole("link", { name: /migros\.com\.tr/ })).toHaveAttribute("href", PAGE);
    await expect(page.getByTestId("link-prompt")).toHaveCount(0);
    // Belirsiz kalem yenisiyle ikilenmedi, adı düzeldi
    expect((await db.select().from(schema.catalogItem).where(eq(schema.catalogItem.id, item.id)))[0].name).toBe("E2E hurma ezmesi");
  } finally {
    await db.delete(schema.lot).where(eq(schema.lot.id, lot.id));
    await db.delete(schema.catalogItem).where(eq(schema.catalogItem.id, item.id));
    await pool.end();
  }
});

test("yeni ürün bağlantıdan eklenir: 6 × 75 g paket 6 kutu olur, seçilen kalem değişince ürün bilgisi kalır", async ({ page }) => {
  await page.goto("/envanter/yeni");
  test.skip((await page.getByRole("textbox", { name: "Ürün bağlantısı" }).count()) === 0, "Yapay zekâ kapalı (ANTHROPIC_API_KEY yok).");
  const { pool, db } = openDb();
  const [ton] = await db.select().from(schema.catalogItem).where(eq(schema.catalogItem.slug, "protein-konservesi"));
  await mock(page, { name: "E2E bağlantı ton balığı", units: 6, size: 75, catalogItemId: null, foundOn: "https://www.ornekmarket.com/ton" });
  await page.goto("/envanter/yeni");
  const input = page.getByRole("textbox", { name: "Ürün bağlantısı" });
  await waitForHydration(input);
  await input.fill(PAGE);
  await input.press("Enter");
  await expect(page.getByTestId("link-result")).toContainText("6 × 75 g");
  await expect(page.getByTestId("link-result")).toContainText("bilgiler ornekmarket.com sayfasından");
  await page.getByLabel("Kalem", { exact: true }).selectOption(ton.id);
  await expect(page.getByLabel("Ürün adı")).toHaveValue("E2E bağlantı ton balığı");
  await expect(page.getByLabel("Miktar", { exact: true })).toHaveValue("6");
  await expect(page.getByLabel("Birim", { exact: true })).toHaveValue("kutu");
  await expect(page.getByLabel("Fiyat (₺)")).toHaveValue("264,95");
  await page.getByTestId("lot-save").click();
  await page.waitForURL(/\/envanter\/[0-9a-f-]{36}/);
  await expect(page.getByText("75 g · 215 kcal")).toBeVisible();
  await db.delete(schema.lot).where(inArray(schema.lot.id, [page.url().match(/[0-9a-f-]{36}/)![0]]));
  await pool.end();
});

test("plandaki görev dokununca yapıldı olur, geri alınır", async ({ page }) => {
  await page.goto("/plan");
  const category = page.getByTestId("plan-category").filter({ hasText: "Yapılacak" });
  const summary = category.locator("summary").first();
  await waitForHydration(summary);
  await summary.click();
  // İçe aktarılan tabloda "Tamam" yazan görevler zaten işaretli ve kilitlidir: açık olanlardan biri
  const open = category.getByTestId("task-row").filter({ has: page.locator('[role="checkbox"][aria-checked="false"]:enabled') }).first();
  const title = (await open.locator("span.font-medium").first().innerText()).trim();
  const task = category.getByTestId("task-row").filter({ hasText: title });
  const box = task.getByRole("checkbox");
  await box.click();
  await expect(box).toBeChecked();
  await expect(task).toContainText("Yapıldı ·");
  await page.reload();
  await waitForHydration(summary);
  await summary.click();
  await expect(box).toBeChecked();
  await box.click();
  await expect(box).not.toBeChecked();
});
