/** Satırı kaydırarak işaretleme ve silme (SPEC §5.6) — gerçek dokunma olaylarıyla, "E2E Evi" ile. */
import { expect, type Locator, type Page, test } from "@playwright/test";
import { eq, inArray } from "drizzle-orm";
import * as schema from "@/lib/db/schema";
import { SWIPE_LEARNED_KEY } from "@/lib/swipe-hint";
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

test("ürün sayfası: sola sonraki, sağa önceki ürün; süzülmüş listede kalır, geri tuşu envantere döner", async ({ page }) => {
  const { pool, db } = openDb();
  const session = await (await page.request.get("/api/auth/get-session")).json();
  const [m] = await db.select().from(schema.membership).where(eq(schema.membership.userId, session.user.id));
  const [item] = await db.select().from(schema.catalogItem).where(eq(schema.catalogItem.slug, "seker-bal"));
  const products = await db
    .insert(schema.product)
    .values(["çevirme bir", "çevirme iki", "çevirme üç"].map((name) => ({ householdId: m.householdId, catalogItemId: item.id, name, source: "manual" as const })))
    .returning();
  const lots = await db
    .insert(schema.lot)
    .values(products.map((p, i) => ({ householdId: m.householdId, catalogItemId: item.id, productId: p.id, quantity: 1, unit: "adet", dateType: "TETT" as const, expiresOn: `2031-0${i + 1}-01` })))
    .returning();
  const title = (name: string) => page.getByRole("heading", { level: 1, name });
  const body = page.getByTestId("lot-page").filter({ visible: true });
  const pager = page.getByTestId("lot-pager").filter({ visible: true });
  try {
    // Süzülmüş liste: yalnızca bu üç ürün
    await page.goto("/envanter?q=%C3%A7evirme");
    const first = page.getByRole("link", { name: /çevirme bir/ }).last();
    await waitForHydration(first);
    await first.click();
    await expect(title("çevirme bir")).toBeVisible();
    await expect(pager).toContainText("1 / 3");
    await waitForHydration(body);

    // Kısa kaydırma, dikey hareket ve listenin başında sağa kaydırma bir şey değiştirmez
    await touchDrag(page, title("çevirme bir"), -50);
    await touchDrag(page, title("çevirme bir"), 20, 120);
    await touchDrag(page, title("çevirme bir"), 230);
    await expect(pager).toContainText("1 / 3");
    await expect(page).toHaveURL(new RegExp(`${lots[0].id}$`));

    await touchDrag(page, title("çevirme bir"), -230);
    await page.waitForURL(new RegExp(`${lots[1].id}$`));
    await expect(title("çevirme iki")).toBeVisible();
    await expect(pager).toContainText("2 / 3");
    await expect(body).toHaveCSS("transform", "none");
    await touchDrag(page, title("çevirme iki"), 230);
    await page.waitForURL(new RegExp(`${lots[0].id}$`));
    await expect(title("çevirme bir")).toBeVisible();
    await expect(body).toHaveCSS("transform", "none");

    // İnternet yokken ürün yerinde kalır
    await page.context().setOffline(true);
    await touchDrag(page, title("çevirme bir"), -230);
    await expect(toast(page, "Bağlantı yok")).toBeVisible();
    await expect(body).toHaveCSS("transform", "none");
    await expect(page).toHaveURL(new RegExp(`${lots[0].id}$`));
    await page.context().setOffline(false);

    // Aynı geçiş ok düğmeleriyle
    await pager.getByRole("link", { name: "Sonraki ürün: çevirme iki" }).click();
    await expect(title("çevirme iki")).toBeVisible();
    await pager.getByRole("link", { name: "Sonraki ürün: çevirme üç" }).click();
    await expect(title("çevirme üç")).toBeVisible();
    await expect(pager.getByRole("link")).toHaveCount(1);

    await page.goBack();
    await expect(page).toHaveURL(/\/envanter\?q=/);

    // Süzgeç kalkınca bütün envanter
    await page.goto("/envanter");
    await waitForHydration(page.getByTestId("lot-row").first());
    await page.goto(`/envanter/${lots[1].id}`);
    await expect(pager).not.toContainText("/ 3");
  } finally {
    await db.delete(schema.lot).where(inArray(schema.lot.id, lots.map((l) => l.id)));
    await db.delete(schema.product).where(inArray(schema.product.id, products.map((p) => p.id)));
    await pool.end();
  }
});

test("kaydırma ipucu ilk HTML'de yerini alır, sonradan belirip sayfayı kaydırmaz; öğrenmiş kişide baştan gizlidir", async ({ page }) => {
  expect(await (await page.request.get("/envanter")).text()).toContain('data-testid="swipe-hint"');
  await page.goto("/envanter");
  await expect(page.getByTestId("swipe-hint")).toBeVisible();
  await page.evaluate((key) => localStorage.setItem(key, "1"), SWIPE_LEARNED_KEY);
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-swipe-learned", "");
  await expect(page.getByTestId("swipe-hint")).toBeHidden();
});
