/** Satırı kaydırarak işaretleme ve silme (SPEC §5.6) — gerçek dokunma olaylarıyla, "E2E Evi" ile. */
import { expect, type Locator, type Page, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import * as schema from "@/lib/db/schema";
import { openDb, waitForHydration } from "./helpers";

async function touchDrag(page: Page, row: Locator, dx: number, dy = 0) {
  await row.scrollIntoViewIfNeeded();
  const box = (await row.boundingBox())!;
  const x = dx < 0 ? 330 : 60;
  const y = box.y + box.height / 2;
  const cdp = await page.context().newCDPSession(page);
  const send = (type: "touchStart" | "touchMove" | "touchEnd", px = 0, py = 0) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: px, y: py }] });
  await send("touchStart", x, y);
  for (let i = 1; i <= 8; i++) await send("touchMove", x + (dx * i) / 8, y + (dy * i) / 8);
  await page.waitForTimeout(120);
  await send("touchEnd");
  await cdp.detach();
}

const toast = (page: Page, text: string) => page.locator("[data-sonner-toast]").filter({ hasText: text });
const open = (page: Page, title: string) => page.getByTestId("list-item").filter({ hasText: title });

test("liste: sağa alındı, sola sil; geri alınır, kısa kaydırma ve dikey hareket bir şey yapmaz", async ({ page }) => {
  await page.goto("/liste");
  const button = page.getByRole("button", { name: "Elle ekle" });
  await waitForHydration(button);
  await button.click();
  const dialog = page.getByRole("dialog").filter({ hasText: "Listeye ekle" });
  await dialog.getByLabel("Ne alınacak?").fill("kaydırma denemesi");
  await dialog.getByRole("button", { name: "Ekle", exact: true }).click();
  const row = open(page, "kaydırma denemesi");
  await expect(row).toBeVisible();
  await expect(dialog).toBeHidden();

  await touchDrag(page, row, 60);
  await touchDrag(page, row, 20, -120);
  await expect(row).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await touchDrag(page, row, -230);
  await toast(page, "listeden silindi").getByRole("button", { name: "Geri al" }).click();
  await expect(row).toBeVisible();

  await touchDrag(page, row, 230);
  const done = page.getByTestId("list-bought").getByTestId("done-item").filter({ hasText: "kaydırma denemesi" });
  await expect(done).toBeVisible();
  await expect(row).toHaveCount(0);

  // Alınmış satır silinip geri alınınca yine "Alınanlar"a döner
  await touchDrag(page, done, -230);
  await expect(done).toHaveCount(0);
  await toast(page, "listeden silindi").last().getByRole("button", { name: "Geri al" }).click();
  await expect(done).toBeVisible();
  await touchDrag(page, done, 230);
  await expect(row).toBeVisible();
});

/** Oturumdaki haneye mutfak konumunda bir ürün ekler */
async function seedLot(page: Page) {
  const session = await (await page.request.get("/api/auth/get-session")).json();
  const userId: string = session.user.id;
  const { pool, db } = openDb();
  try {
    const [m] = await db.select().from(schema.membership).where(eq(schema.membership.userId, userId));
    const [place] = await db.select().from(schema.location).where(eq(schema.location.householdId, m.householdId));
    const [aa] = await db.select().from(schema.catalogItem).where(eq(schema.catalogItem.slug, "pil-aa"));
    const [l] = await db
      .insert(schema.lot)
      .values({ householdId: m.householdId, catalogItemId: aa.id, locationId: place.id, quantity: 7, unit: "adet", createdBy: userId, updatedBy: userId })
      .returning();
    return { id: l.id, locationId: place.id };
  } finally {
    await pool.end();
  }
}

test("envanter: sola atıldı; geri alınınca satır stoğa döner, dokunmak ürünü açar", async ({ page }) => {
  const { id } = await seedLot(page);
  await page.goto("/envanter");
  const link = page.locator(`li a[href="/envanter/${id}"]`);
  await waitForHydration(link);
  await touchDrag(page, page.locator("li").filter({ has: page.locator(`a[href="/envanter/${id}"]`) }), -230);
  await expect(link).toHaveCount(0);
  await toast(page, "atıldı").getByRole("button", { name: "Geri al" }).click();
  await expect(link).toBeVisible();
  await expect(page).toHaveURL(/\/envanter$/);
  await link.tap();
  await page.waitForURL(new RegExp(`${id}$`));
});

test("tur: sağa doğru, sola burada değil; geri alınınca kart döner", async ({ page }) => {
  const { id, locationId } = await seedLot(page);
  await page.goto(`/tur/${locationId}`);
  const card = page.locator(`[data-lot-id="${id}"]`);
  await expect(card).toBeVisible();
  // Kartın üst kısmından tutulur: ortasında miktar düğmeleri var
  const grip = card.getByRole("heading");
  await waitForHydration(card.getByRole("button").first());
  await touchDrag(page, grip, 230);
  await expect(card.getByTestId("lot-verified")).toBeVisible();
  await touchDrag(page, grip, -230);
  await expect(card).toHaveCount(0);
  await toast(page, "konumu boşaltıldı").getByRole("button", { name: "Geri al" }).click();
  await expect(card).toBeVisible();
});
