/**
 * Kesinti modu kiti: sunucuda hesaplanıp sayfayla cihaza gönderilir ve IndexedDB'ye yazılır; bağlantı
 * yokken kesinti ekranı (özerklik, kişi başı pay, powerbank bütçesi) bu kit ve cihazdaki lotlarla çalışır.
 */
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { lot, product } from "@/lib/db/schema";
import { autonomyNeeds } from "@/lib/engine/autonomy";
import type { PlanInput } from "@/lib/engine/types";
import { kitItems, rationGuide } from "@/lib/outage/plan";
import type { OutageKit } from "@/lib/outage/types";
import { loadFoodFacts } from "./food-facts";
import { buildEngineInput, type HouseholdModel, primaryPlan, toCatalogItemInput } from "./model";

/** Planı olmayan hane için varsayılan (yalnızca günlük ihtiyaç hesabında kullanılır; süre önemsiz). */
const FALLBACK_PLAN: PlanInput = { days: 3, outages: [], evacuation: false, seasonMode: "auto", campStove: false };

export async function buildOutageKit(db: Db, model: HouseholdModel, today: string, now: Date = new Date()): Promise<OutageKit> {
  const home = primaryPlan(model);
  const input = buildEngineInput(model, home && !home.evacuation ? home : FALLBACK_PLAN, today);
  const needs = autonomyNeeds(input);
  const { people, pets } = rationGuide(input, needs.heat);
  const items = kitItems(model.catalog.map((e) => ({ id: e.item.id, input: toCatalogItemInput(e) })));

  // Stoktaki ürünlerin paket kalorisi (çevrimdışı ürün kaydında bu alan yok)
  const rows = await db
    .selectDistinct({ id: product.id, kcal: product.kcalPerPack })
    .from(lot)
    .innerJoin(product, eq(product.id, lot.productId))
    .where(and(eq(lot.householdId, model.household.id), inArray(lot.status, ["active", "opened", "in_bag"]), isNotNull(product.kcalPerPack)));
  const productKcal: Record<string, number> = {};
  for (const r of rows) if (r.kcal != null && r.kcal > 0) productKcal[r.id] = r.kcal;

  return {
    version: 1,
    householdId: model.household.id,
    generatedAt: now.toISOString(),
    today,
    needs,
    params: model.params,
    rations: people,
    pets,
    items,
    productKcal,
    foodFacts: await loadFoodFacts(db, model.household.id),
    homePlan: home && !home.evacuation ? { id: home.id, name: home.name, days: home.days, campStove: home.campStove } : null,
  };
}
