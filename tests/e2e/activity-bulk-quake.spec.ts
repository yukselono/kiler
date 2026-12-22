/**
 * Envanterde toplu işlem ve son hareketler (SPEC §5.17), deprem sonrası kontrol (SPEC §5.18) — "E2E Evi" ile.
 * Deprem verisi dış servisten çekilmez: test, İstanbul'a yakın bir depremi veritabanına yazar ve işi verisiz çalıştırır.
 */
import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";
import { and, eq, isNull } from "drizzle-orm";
import * as schema from "@/lib/db/schema";
import { createLot } from "@/lib/services/lots";
import { syncQuakes } from "@/lib/services/quake";
import { openDb, waitForHydration } from "./helpers";

const toast = (page: Page, text: string) => page.locator("[data-sonner-toast]").filter({ hasText: text });

/** Oturumdaki hanenin kimliği: tur sayfasındaki konum düğmesinden. */
async function householdOf(page: Page) {
  await page.goto("/tur");
  const button = page.getByTestId("location-button").filter({ hasText: "Merdiven altı" });
  const locationId = (await button.getAttribute("data-location-id"))!;
  const { pool, db } = openDb();
  try {
    const [loc] = await db.select().from(schema.location).where(eq(schema.location.id, locationId));
    const locs = await db.select().from(schema.location).where(eq(schema.location.householdId, loc.householdId));
    return { householdId: loc.householdId, locs };
  } finally {
    await pool.end();
  }
}

test("toplu işlem: seçilen lotlar taşınır ve geri alınır, tüketilir; son hareketlerde görünür ve süzülür", async ({ page }) => {
  const { householdId, locs } = await householdOf(page);
  const kitchen = locs.find((l) => l.name === "Mutfak dolabı")!.id;
  const { pool, db } = openDb();
  let lots: { id: string }[];
  try {
    const [water] = await db
      .select({ id: schema.catalogItem.id })
      .from(schema.catalogItem)
      .where(and(eq(schema.catalogItem.slug, "icme-suyu"), isNull(schema.catalogItem.householdId)));
    lots = [
      await createLot(db, householdId, null, { catalogItemId: water.id, quantity: 7.3, unit: "L", locationId: kitchen }),
      await createLot(db, householdId, null, { catalogItemId: water.id, quantity: 6.1, unit: "L", locationId: kitchen }),
    ];
  } finally {
    await pool.end();
  }

  await page.goto("/envanter");
  const toggle = page.getByTestId("bulk-toggle");
  await waitForHydration(toggle);
  await toggle.click();
  await expect(page.getByTestId("bulk-count")).toHaveText("Lotlara dokunarak seçin");
  await page.getByRole("checkbox", { name: "İçme suyu, 7,3 L" }).click();
  await page.getByRole("checkbox", { name: "İçme suyu, 6,1 L" }).click();
  await expect(page.getByTestId("bulk-count")).toHaveText("2 lot seçili");

  await page.getByTestId("bulk-move").click();
  await page.getByLabel("Yeni konum").selectOption({ label: "Kapalı balkon dolabı" });
  await page.getByTestId("bulk-move-confirm").click();
  await expect(toast(page, "2 lot taşındı.")).toBeVisible();
  // Seçim kipi kapandı: satırlar yeniden bağlantı
  await expect(page.getByTestId("bulk-bar")).toBeHidden();
  await toast(page, "2 lot taşındı.").getByRole("button", { name: "Geri al" }).click();
  await expect(toast(page, "Geri alındı")).toBeVisible();

  const check = openDb();
  try {
    const rows = await check.db.select().from(schema.lot).where(eq(schema.lot.householdId, householdId));
    for (const l of lots) expect(rows.find((r) => r.id === l.id)).toMatchObject({ locationId: kitchen, status: "active" });
  } finally {
    await check.pool.end();
  }

  await page.getByTestId("bulk-toggle").click();
  await page.getByRole("checkbox", { name: "İçme suyu, 6,1 L" }).click();
  await page.getByTestId("bulk-consume").click();
  await expect(toast(page, "1 lot tüketildi olarak işaretlendi.")).toBeVisible();

  await page.getByTestId("inventory-menu").click();
  await page.getByTestId("activity-link").click();
  await page.waitForURL(/\/hareketler$/);
  const list = page.getByTestId("activity-list");
  await expect(list).toContainText("2 ürün taşındı");
  await expect(list).toContainText("tüketildi");
  await page.getByRole("link", { name: "Taşınan" }).click();
  await page.waitForURL(/tur=tasima/);
  const rows = page.getByTestId("activity-row");
  await expect(rows.first()).toContainText("taşındı");
  for (const text of await rows.allInnerTexts()) expect(text).toMatch(/taşındı/);
});

test("deprem: panoda şerit, durum bildirimi ve kontrol listesi", async ({ page }) => {
  const id = `afad:e2e-${randomUUID().slice(0, 8)}`;
  const { pool, db } = openDb();
  try {
    // İstanbul il merkezine ≈ 20 km, 10 dakika önce
    await db.insert(schema.quake).values({ id, source: "afad", occurredAt: new Date(Date.now() - 10 * 60_000), lat: 40.9, lon: 29.15, depthKm: 9, magnitude: 5.3, place: "Marmara Denizi", province: null });
    await syncQuakes(db, { events: [], pushConfig: null });
  } finally {
    await pool.end();
  }
  try {
    await page.goto("/pano");
    const banner = page.getByTestId("quake-banner");
    await expect(banner).toContainText("M5,3 deprem");
    await banner.click();
    await page.waitForURL(/\/deprem\?d=/);

    const active = page.getByTestId("quake-active");
    await expect(active).toContainText("Marmara Denizi");
    await expect(page.getByTestId("quake-members")).toContainText("Haber yok");
    const safe = page.getByTestId("quake-safe");
    await waitForHydration(safe);
    await safe.click();
    await expect(toast(page, "Durumunuz kaydedildi")).toBeVisible();
    await expect(page.getByTestId("quake-members")).toContainText("İyi");
    await expect(safe).toHaveAttribute("aria-pressed", "true");

    // Kontrol listesi: işaret cihazda kalır; aile kartı boş olduğundan eksikler gösterilir
    await expect(page.getByTestId("quake-checklist")).toContainText("Aile kartına yazılmamış");
    await page.getByTestId("quake-step").first().click();
    await expect(page.getByText("1 / 8 adım tamam")).toBeVisible();
    await page.reload();
    await expect(page.getByText("1 / 8 adım tamam")).toBeVisible();
    await expect(page.getByTestId("quake-recent")).toContainText("Marmara Denizi");
  } finally {
    const clean = openDb();
    try {
      await clean.db.delete(schema.alert).where(eq(schema.alert.subjectId, id));
      await clean.db.delete(schema.quake).where(eq(schema.quake.id, id));
    } finally {
      await clean.pool.end();
    }
  }
});
