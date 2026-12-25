/** Konuma ve riske göre plan (SPEC §5.23): eski planda risk seçme, öneriyi izleyen süre ve çanta — "E2E Evi" ile. */
import { expect, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import * as schema from "@/lib/db/schema";
import { openDb, waitForHydration } from "./helpers";

test("eski planda riskler seçilir: Ankara'da siber saldırı ve salgın, çanta kapanır, ürünler değişir", async ({ page }) => {
  const { pool, db } = openDb();
  const [home] = await db.select().from(schema.household).where(eq(schema.household.name, "E2E Evi"));
  const plans = await db.select().from(schema.plan).where(eq(schema.plan.householdId, home.id));
  try {
    await page.goto("/plan");
    const pick = page.getByTestId("risk-prompt").getByTestId("plan-pick-risks");
    await waitForHydration(pick);
    await pick.click();
    const box = page.getByTestId("risk-section");
    await box.getByLabel("Ülke").selectOption("TR");
    await box.getByLabel("İl", { exact: true }).selectOption("Ankara");
    await expect(page.getByTestId("risk-suggestion")).toContainText("Önerilen süre: 7 gün");
    const bag = box.getByRole("switch", { name: /Çıkış çantası/ });
    await expect(bag).not.toBeChecked();

    await page.getByTestId("risk-deprem").getByRole("checkbox").click();
    await page.getByTestId("risk-siber").getByRole("checkbox").click();
    await page.getByTestId("risk-salgin").getByRole("checkbox").click();
    await expect(page.getByTestId("risk-suggestion")).toContainText("Önerilen süre: 14 gün");
    await page.getByLabel("Salgın: düzey").selectOption("low");
    await expect(page.getByTestId("risk-suggestion")).toContainText("Önerilen süre: 7 gün");
    await page.getByLabel("Salgın: düzey").selectOption("auto");
    await page.getByRole("button", { name: "Kaydet", exact: true }).click();

    await expect(page.getByTestId("plan-risks")).toContainText("siber saldırı ve salgın risklerine göre");
    await expect(page.getByTestId("plan-risks")).not.toContainText("deprem");
    await expect(page.getByTestId("risk-prompt")).toHaveCount(0);
    const saved = await db.select().from(schema.plan).where(eq(schema.plan.householdId, home.id));
    expect(saved.find((p) => !p.evacuation && p.risks)).toMatchObject({ days: 14, risks: { siber: "auto", salgin: "auto" } });
    expect(saved.filter((p) => p.evacuation && p.active)).toEqual([]);

    const notes = page.locator("details").filter({ hasText: "Risklere göre ne yapmalı" }).first();
    await notes.locator("summary").click();
    await expect(notes).toContainText("Siber saldırı");
    await expect(notes).toContainText("Almanız gerekmez");
  } finally {
    // Sonraki testler hanenin ilk haliyle çalışır
    await db.update(schema.household).set({ country: home.country, city: home.city, district: home.district, lat: home.lat, lon: home.lon }).where(eq(schema.household.id, home.id));
    for (const p of plans) await db.update(schema.plan).set({ days: p.days, outages: p.outages, risks: p.risks, active: p.active, name: p.name }).where(eq(schema.plan.id, p.id));
    await pool.end();
  }
  // Hedefler ilk planla yeniden hesaplanır
  await page.reload();
  const edit = page.getByTestId("plan-edit");
  await waitForHydration(edit);
  await edit.click();
  await page.getByRole("button", { name: "Kaydet", exact: true }).click();
  await expect(page.getByTestId("risk-prompt")).toBeVisible();
});
