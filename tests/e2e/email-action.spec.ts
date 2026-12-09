/** AC-ALR-04: e-postadaki "Tüketildi" bağlantısı bir kez çalışır; ikinci tıklamada "kullanıldı" gösterilir. */
import { expect, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { catalogItem, lot, membership } from "@/lib/db/schema";
import { createActionToken } from "@/lib/services/notify";
import { openDb } from "./helpers";

test("Tüketildi bağlantısı: onay → tamam → ikinci kez kullanılamaz", async ({ page }) => {
  // Oturumdaki test kullanıcısı ve hanesi
  const session = await (await page.request.get("/api/auth/get-session")).json();
  const userId: string = session.user.id;

  const { pool, db } = openDb();
  try {
    const [m] = await db.select().from(membership).where(eq(membership.userId, userId));
    const [aa] = await db.select({ id: catalogItem.id }).from(catalogItem).where(eq(catalogItem.slug, "pil-aa"));
    const [l] = await db
      .insert(lot)
      .values({ householdId: m.householdId, catalogItemId: aa.id, quantity: 4, unit: "adet", createdBy: userId, updatedBy: userId })
      .returning({ id: lot.id });
    const url = await createActionToken(db, { householdId: m.householdId, userId, alertId: null, action: "consume", subjectId: l.id });
    const actionPath = new URL(url).pathname;

    // Bağlantıyı açmak (ön izleyiciler dahil) hiçbir şeyi değiştirmez
    await page.goto(actionPath);
    await expect(page.getByRole("heading", { name: "Bu ürünü tüketildi olarak işaretleyelim mi?" })).toBeVisible();
    const statusOf = async () => (await db.select({ s: lot.status }).from(lot).where(eq(lot.id, l.id)))[0].s;
    expect(await statusOf()).toBe("active");

    await page.getByRole("button", { name: "Evet, tüketildi" }).click();
    await expect(page.getByText("Tüketildi olarak işaretlendi.")).toBeVisible();
    expect(await statusOf()).toBe("consumed");

    // İkinci tıklama: aynı bağlantı yeniden açılır ya da form yeniden gönderilir
    const again = await page.goto(actionPath);
    expect(again?.status()).toBe(410);
    await expect(page.getByText("Bu bağlantı daha önce kullanıldı. Düğmeler tek kullanımlıktır.")).toBeVisible();
    const repost = await page.request.post(actionPath);
    expect(repost.status()).toBe(410);
    expect(await repost.text()).toContain("daha önce kullanıldı");
  } finally {
    await pool.end();
  }
});
