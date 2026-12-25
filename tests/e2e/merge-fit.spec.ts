/** Ayrı kayıtları birleştirme ve plan ile listenin toplam gıdayı izlemesi (SPEC §5.4, §5.6) — "E2E Evi" ile. */
import { expect, test } from "@playwright/test";
import { and, eq, inArray } from "drizzle-orm";
import * as schema from "@/lib/db/schema";
import { openDb, waitForHydration } from "./helpers";

async function household(db: ReturnType<typeof openDb>["db"]) {
  const [h] = await db.select({ id: schema.household.id }).from(schema.household).where(eq(schema.household.name, "E2E Evi"));
  return h.id;
}
async function item(db: ReturnType<typeof openDb>["db"], slug: string) {
  const [c] = await db.select().from(schema.catalogItem).where(eq(schema.catalogItem.slug, slug));
  return c;
}

test("aynı ürünün kayıtları birleşir, geri alınınca ayrılır", async ({ page }) => {
  const { pool, db } = openDb();
  const ids: string[] = [];
  try {
    const row = { householdId: await household(db), catalogItemId: (await item(db, "sabun")).id, quantity: 3, unit: "adet", note: "Fiş (Örnek): E2E SABUN", price: 10 };
    ids.push(...(await db.insert(schema.lot).values([row, row]).returning({ id: schema.lot.id })).map((r) => r.id));
    const quantities = async () => (await db.select().from(schema.lot).where(inArray(schema.lot.id, ids))).filter((l) => l.status === "active").map((l) => l.quantity);

    await page.goto("/envanter");
    const card = page.getByTestId("duplicates");
    const merge = card.getByRole("button", { name: "Birleştir" });
    await waitForHydration(card.locator("summary"));
    await card.locator("summary").click();
    await expect(card).toContainText("2 kayıt → 6 adet");
    await merge.click();
    await expect(card).toHaveCount(0);
    expect(await quantities()).toEqual([6]);
    await page.getByRole("button", { name: "Geri al" }).click();
    await expect(card).toHaveCount(1);
    expect(await quantities()).toEqual([3, 3]);
  } finally {
    if (ids.length) await db.delete(schema.lot).where(inArray(schema.lot.id, ids));
    await pool.end();
  }
});

test("toplam gıda yetince hazır yemek eksiği kapanır, listedeki satır çıkarılır", async ({ page }) => {
  const { pool, db } = openDb();
  let lotId: string | null = null;
  let listId: string | null = null;
  let parked: string[] = [];
  let restoreTarget: (() => Promise<void>) | null = null;
  try {
    const householdId = await household(db);
    const ready = await item(db, "hazir-yemek-konservesi");
    // Önceki testler hazır yemek eklemiş olabilir: eksik kendi stoğuyla değil, diğer gıdalarla kapanmalı
    const own = and(eq(schema.lot.householdId, householdId), eq(schema.lot.catalogItemId, ready.id), eq(schema.lot.status, "active"));
    parked = (await db.update(schema.lot).set({ status: "consumed" }).where(own).returning({ id: schema.lot.id })).map((r) => r.id);
    const [plan] = (await db.select().from(schema.plan).where(eq(schema.plan.householdId, householdId))).filter((p) => p.active && !p.evacuation);
    // İçe aktarma testi hedefi elle girilmiş yapar; elle girilen hedefi başka gıda kapatmaz
    const computed = and(eq(schema.target.planId, plan.id), eq(schema.target.catalogItemId, ready.id));
    restoreTarget = async () => void (await db.update(schema.target).set({ isOverride: true }).where(computed));
    const [before] = await db.select({ manual: schema.target.isOverride }).from(schema.target).where(computed);
    if (before.manual) await db.update(schema.target).set({ isOverride: false }).where(computed);
    else restoreTarget = null;
    const [list] = await db.insert(schema.listItem).values({ householdId, catalogItemId: ready.id, planId: plan.id, title: "E2E fazla gıda", quantity: 900, unit: "paket", store: "Örnek" }).returning();
    listId = list.id;
    const [lot] = await db.insert(schema.lot).values({ householdId, catalogItemId: (await item(db, "protein-konservesi")).id, quantity: 390_000, unit: "kcal" }).returning();
    lotId = lot.id;

    await page.goto("/plan?goster=kritik");
    const row = page.getByTestId("target-row").filter({ hasText: "Hazır yemek konservesi" });
    await expect(row).toContainText("Tamam");
    await expect(row).toContainText("diğer gıdalardan");

    await page.goto("/liste");
    const card = page.getByTestId("list-fit");
    await expect(card).toContainText("900 paket → gerekmiyor");
    const update = card.getByRole("button", { name: "Listeyi güncelle" });
    await waitForHydration(update);
    await update.click();
    await expect(page.getByTestId("list-item").filter({ hasText: "E2E fazla gıda" })).toHaveCount(0);
    await page.getByRole("button", { name: "Geri al" }).click();
    await expect(page.getByTestId("list-item").filter({ hasText: "E2E fazla gıda" })).toBeVisible();
  } finally {
    if (lotId) await db.delete(schema.lot).where(eq(schema.lot.id, lotId));
    await restoreTarget?.();
    if (parked.length) await db.update(schema.lot).set({ status: "active" }).where(inArray(schema.lot.id, parked));
    if (listId) await db.delete(schema.listItem).where(eq(schema.listItem.title, "E2E fazla gıda"));
    await pool.end();
  }
});
