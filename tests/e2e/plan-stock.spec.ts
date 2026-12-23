/** Plandan doğrudan stok ekleme ve envanterde olup plana sayılmayan kayıt (SPEC §5.4). */
import { expect, test } from "@playwright/test";
import * as schema from "@/lib/db/schema";
import { and, eq, inArray } from "drizzle-orm";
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

test("kalori eksiği için ürünler seçilir, listeye ayrı satırlar olarak girer; alınan kendi adıyla stoğa geçer", async ({ page }) => {
  // Ortak hanede bu hedef dolu: test kendi eksiğini açar
  const { pool, db } = openDb();
  const { user } = await (await page.request.get("/api/auth/get-session")).json();
  const [m] = await db.select().from(schema.membership).where(eq(schema.membership.userId, user.id));
  const [ready] = await db.select().from(schema.catalogItem).where(eq(schema.catalogItem.slug, "hazir-yemek-konservesi"));
  const plans = await db.select({ id: schema.plan.id }).from(schema.plan).where(eq(schema.plan.householdId, m.householdId));
  await db
    .update(schema.target)
    .set({ isOverride: true, overrideQuantity: 24_000 })
    .where(and(eq(schema.target.catalogItemId, ready.id), inArray(schema.target.planId, plans.map((p) => p.id))));
  await pool.end();

  await page.goto("/plan");
  const category = page.getByTestId("plan-category").filter({ hasText: "Gıda" });
  const row = category.getByTestId("target-row").filter({ hasText: "Hazır yemek konservesi" });
  const toggle = row.getByRole("button").first();
  await category.locator("summary").first().click();
  await waitForHydration(toggle);
  await toggle.click();
  const picks = row.getByTestId("picks");
  await expect(picks).toContainText("Barbunya pilaki 400 g");
  await picks.getByRole("button", { name: "Ürünleri seç" }).click();

  const drawer = page.getByRole("dialog").filter({ hasText: "Ne almalı?" });
  await expect(drawer.getByTestId("picks-total")).toContainText("Eksiği karşılıyor");
  const sarma = drawer.getByRole("group", { name: "Yaprak sarma 400 g adedi" });
  const count = Number(await sarma.locator("output").innerText());
  await sarma.getByRole("button", { name: "Azalt" }).click();
  await sarma.getByRole("button", { name: "Azalt" }).click();
  await expect(drawer.getByTestId("picks-total")).toContainText("eksik kalır");
  await drawer.getByRole("button", { name: "Listeye ekle" }).click();
  await expect(drawer).toBeHidden();
  await expect(picks).toContainText("Listenizde");

  await page.goto("/liste");
  await expect(page.getByTestId("list-item").filter({ hasText: "Yaprak sarma 400 g" })).toContainText(`${count - 2} adet`);
  await expect(page.getByTestId("list-item").filter({ hasText: "Hazır yemek konservesi" })).toHaveCount(0);

  // Alınan ürün kendi adıyla stoğa girer, diğer önerileri düşürmez
  await page.getByRole("checkbox", { name: "Yaprak sarma 400 g alındı", exact: true }).click();
  await page.locator("[data-sonner-toast]").filter({ hasText: "Yaprak sarma" }).getByRole("button", { name: "Stoğa ekle" }).click();
  await page.getByTestId("stock-save").click();
  await expect(page.getByTestId("stock-save")).toHaveCount(0);
  await expect(page.getByTestId("list-item").filter({ hasText: "Barbunya pilaki 400 g" })).toBeVisible();
  await page.goto("/envanter");
  await expect(page.getByRole("main").getByText("Yaprak sarma 400 g").first()).toBeVisible();
});
