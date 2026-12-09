"use server";

import { and, eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { type ActionResult, runAction, UserError } from "@/lib/actions/result";
import { todayInTz } from "@/lib/dates";
import { db } from "@/lib/db/client";
import { plan } from "@/lib/db/schema";
import { getBudgetPlan, monthListItems, setMonthlyBudget, setPriceEstimate } from "@/lib/services/budget";
import { PrefError, visibleCatalogItem } from "@/lib/services/catalog-prefs";
import { addToList } from "@/lib/services/list";
import { loadHouseholdModel } from "@/lib/services/model";
import { assertHousehold, parseInput } from "../../ayarlar/_lib/server";

const moneySchema = z
  .number("Tutar sayı olmalı.")
  .finite("Tutar sayı olmalı.")
  .min(0, "Tutar eksi olamaz.")
  .max(10_000_000, "Tutar çok büyük.")
  .nullable()
  .transform((v) => (v == null || v === 0 ? null : Math.round(v * 100) / 100));

/** Hanenin aylık hazırlık bütçesi (₺); null ya da 0 = bütçe yok. */
export async function saveMonthlyBudgetAction(householdId: string, value: number | null): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await assertHousehold(householdId, "editor");
    await setMonthlyBudget(db, ctx.householdId, parseInput(moneySchema, value));
    refresh();
    return undefined;
  });
}

/** Bir kalemin tahmini fiyatı (bir satın alma birimi için, ₺); null = sil. */
export async function savePriceEstimateAction(householdId: string, catalogItemId: string, price: number | null): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await assertHousehold(householdId, "editor");
    const id = parseInput(z.uuid("Kalem bulunamadı."), catalogItemId);
    try {
      await visibleCatalogItem(db, ctx.householdId, id);
    } catch (e) {
      if (e instanceof PrefError) throw new UserError(e.message);
      throw e;
    }
    await setPriceEstimate(db, ctx.householdId, id, parseInput(moneySchema, price));
    refresh();
    return undefined;
  });
}

/**
 * Bütçe planının bu ayki alımlarını alışveriş listesine ekler. Plan sunucuda yeniden hesaplanır; aynı kalem listede
 * varsa miktar büyük olanla güncellenir (tekrar basmak çoğaltmaz).
 */
export async function addBudgetMonthToListAction(householdId: string, planId: string): Promise<ActionResult<{ added: number; updated: number }>> {
  return runAction(async () => {
    const ctx = await assertHousehold(householdId, "editor");
    const id = parseInput(z.uuid("Plan bulunamadı."), planId);
    const [p] = await db
      .select()
      .from(plan)
      .where(and(eq(plan.id, id), eq(plan.householdId, ctx.householdId)));
    if (!p) throw new UserError("Plan bulunamadı.");
    const model = await loadHouseholdModel(db, ctx.householdId);
    const today = todayInTz(ctx.household.timezone);
    const budget = await getBudgetPlan(db, model, p, today);
    const month = budget.result?.months[0];
    if (!month || month.month !== today.slice(0, 7)) throw new UserError("Bu ay için planlanan alım yok.");
    const res = await addToList(db, ctx.householdId, ctx.user.id, monthListItems(month, p.id, budget.stock));
    refresh();
    return res;
  });
}
