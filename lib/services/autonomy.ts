/**
 * "Kaç gün dayanırız?" — etkin planlar için özerklik hesabı (lib/engine/autonomy.ts) veritabanı köprüsü.
 * Next.js'e bağlı değildir: pano, haftalık özet (lib/services/notify.ts) ve testler kullanabilir.
 *
 * Haftalık özete eklemek için (koordinatör notu):
 *   const rows = await getAutonomy(db, model, today);
 *   const lines = autonomyDigestLines(rows);  // ["Ev planı (14 gün): Stok yaklaşık 4,9 gün yeter; ilk biten: su. …"]
 */
import type { Db } from "@/lib/db/client";
import type { Plan } from "@/lib/db/schema";
import { autonomyNeeds, computeAutonomy, type AutonomyResult } from "@/lib/engine/autonomy";
import type { LotInput } from "@/lib/engine/types";
import { activePlans, buildEngineInput, type HouseholdModel, toCatalogItemInput, toPlanInput } from "./model";
import { loadStockLots } from "./targets";

export interface PlanAutonomy {
  plan: Pick<Plan, "id" | "name" | "days" | "evacuation">;
  result: AutonomyResult;
}

/** Bir plan için özerklik (lotlar verilmezse yüklenir). */
export function planAutonomy(model: HouseholdModel, p: Plan, lots: LotInput[], today: string): PlanAutonomy {
  const input = buildEngineInput(model, p, today);
  const planInput = toPlanInput(p);
  const result = computeAutonomy({
    needs: autonomyNeeds(input),
    scenario: { outages: planInput.outages, evacuation: planInput.evacuation, campStove: planInput.campStove },
    lots,
    catalog: model.catalog.map(toCatalogItemInput),
    today,
    params: model.params,
    planDays: p.days,
  });
  return { plan: { id: p.id, name: p.name, days: p.days, evacuation: p.evacuation }, result };
}

/** Etkin planların hepsi için (ev planları önce, acil çanta sonra). */
export async function getAutonomy(db: Db, model: HouseholdModel, today: string): Promise<PlanAutonomy[]> {
  const plans = activePlans(model);
  if (plans.length === 0) return [];
  const lots = await loadStockLots(db, model);
  return plans
    .map((p) => planAutonomy(model, p, lots, today))
    .sort((a, b) => Number(a.plan.evacuation) - Number(b.plan.evacuation));
}

/** Haftalık özet için düz metin satırları (saf). */
export function autonomyDigestLines(rows: readonly PlanAutonomy[]): string[] {
  return rows.map((r) => `${r.plan.name} (${r.plan.days} gün): ${r.result.reason}`);
}
