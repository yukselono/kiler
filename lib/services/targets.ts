/**
 * Hedeflerin hesaplanıp saklanması ve plan bazında stok/eksik/skor hesabı.
 * Motor saf fonksiyonlardır (lib/engine); bu katman veritabanı ile motor arasında köprüdür.
 */
import { and, eq, inArray, notInArray, sql } from "drizzle-orm";
import { TASK_CATEGORY } from "@/lib/catalog/buyable";
import type { Db } from "@/lib/db/client";
import { lot, type Plan, product, target, type TargetRow } from "@/lib/db/schema";
import { buildContext, computeScore, computeStock, computeTargets, coverFoodGaps } from "@/lib/engine";
import type { EngineResult, LotInput, ScoreResult, StockLine, Target } from "@/lib/engine/types";
import { withFoodPack } from "@/lib/inventory/food-pack";
import { receiptTextOf } from "@/lib/paste/match";
import { loadFoodFacts } from "./food-facts";
import { buildEngineInput, type HouseholdModel, loadHouseholdModel, toCatalogItemInput } from "./model";

export interface RecomputeResult {
  planId: string;
  result: EngineResult;
}

/**
 * Hanenin (ya da verilen) planlarının hedeflerini yeniden hesaplar ve saklar.
 * Elle değiştirilmiş hedefler ("elle") korunur: yalnızca hesaplanan değer güncellenir (AC-ENG-04).
 */
export async function recomputeTargets(
  db: Db,
  householdId: string,
  opts: { today: string; planIds?: string[]; model?: HouseholdModel },
): Promise<RecomputeResult[]> {
  const model = opts.model ?? (await loadHouseholdModel(db, householdId));
  const plans = model.plans.filter((p) => (opts.planIds ? opts.planIds.includes(p.id) : p.active));
  const out: RecomputeResult[] = [];
  for (const p of plans) {
    const result = computeTargets(buildEngineInput(model, p, opts.today));
    await storeTargets(db, model, p, result.targets);
    out.push({ planId: p.id, result });
  }
  return out;
}

async function storeTargets(db: Db, model: HouseholdModel, p: Plan, targets: Target[]) {
  const now = new Date();
  const rows = targets
    .map((t) => {
      const entry = model.bySlug.get(t.slug);
      if (!entry) return null;
      return {
        planId: p.id,
        catalogItemId: entry.item.id,
        quantity: t.quantity,
        unit: t.unit,
        priority: t.priority,
        reason: t.reason,
        trace: t.trace,
        pack: t.pack ?? null,
        note: t.note ?? null,
        computedAt: now,
      };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);

  await db.transaction(async (tx) => {
    if (rows.length > 0) {
      await tx
        .insert(target)
        .values(rows)
        .onConflictDoUpdate({
          target: [target.planId, target.catalogItemId],
          set: {
            quantity: sql`excluded.quantity`,
            unit: sql`excluded.unit`,
            priority: sql`excluded.priority`,
            reason: sql`excluded.reason`,
            trace: sql`excluded.trace`,
            pack: sql`excluded.pack`,
            note: sql`excluded.note`,
            computedAt: sql`excluded.computed_at`,
          },
        });
    }
    // Artık hesaplanmayan ve elle değiştirilmemiş hedefleri kaldır.
    const keep = rows.map((r) => r.catalogItemId);
    await tx
      .delete(target)
      .where(
        and(
          eq(target.planId, p.id),
          eq(target.isOverride, false),
          keep.length ? notInArray(target.catalogItemId, keep) : sql`true`,
        ),
      );
  });
}

/** Saklanan hedef satırı → etkin hedef (elle değer varsa o). */
export function effectiveTarget(row: TargetRow, slug: string): Target & { computedQuantity: number; isOverride: boolean } {
  const isOverride = row.isOverride && row.overrideQuantity != null;
  return {
    slug,
    quantity: isOverride ? (row.overrideQuantity as number) : row.quantity,
    unit: row.unit,
    priority: row.priority,
    reason: row.reason,
    trace: row.trace,
    pack: row.pack ?? undefined,
    note: row.overrideNote ?? row.note ?? undefined,
    computedQuantity: row.quantity,
    isOverride,
  };
}

export interface PlanStock {
  plan: Plan;
  /** `atHome` (yalnızca acil çanta): çantada eksik ama evdeki stok karşılıyor; satın alınmaz, çantaya konur */
  lines: (StockLine & { isOverride: boolean; computedQuantity: number; catalogItemId: string; atHome: boolean })[];
  score: ScoreResult;
}

/** Bir planın hedefleri + hanenin lotları → stok satırları ve hazırlık skoru. */
export async function getPlanStock(db: Db, model: HouseholdModel, p: Plan, today: string): Promise<PlanStock> {
  const [targetRows, lots] = await Promise.all([
    db.select().from(target).where(eq(target.planId, p.id)),
    loadStockLots(db, model),
  ]);
  return computePlanStock(model, p, today, targetRows, lots);
}

/** Birden çok planın saklanan hedefleri tek sorguda (günlük iş: plan başına ayrı okuma yerine). */
export async function loadTargetRows(db: Db, planIds: string[]): Promise<TargetRow[]> {
  if (!planIds.length) return [];
  return db.select().from(target).where(inArray(target.planId, planIds));
}

/** `getPlanStock`'un veritabanısız hâli: hedef satırları ve lotlar önceden okunmuşsa (günlük iş). */
export function computePlanStock(model: HouseholdModel, p: Plan, today: string, targetRows: TargetRow[], lots: LotInput[]): PlanStock {
  const targets = targetRows
    .filter((row) => row.planId === p.id)
    .map((row) => {
      const entry = model.byId.get(row.catalogItemId);
      return entry ? { row, entry, t: effectiveTarget(row, entry.item.slug) } : null;
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  // Yapıldı işaretlenen görev stokta bir kayıt gibi sayılır; envantere kayıt açılmaz
  const doneTasks = targets
    .filter((x) => x.entry.pref?.doneOn && x.entry.item.category === TASK_CATEGORY)
    .map((x): LotInput => ({ id: `task:${x.entry.item.slug}`, slug: x.entry.item.slug, quantity: x.t.quantity, unit: x.t.unit, status: "active", dateType: "none", expiresOn: null }));
  const base = { lots: doneTasks.length ? [...lots, ...doneTasks] : lots, today, days: p.days, evacuation: p.evacuation, params: model.params, catalog: model.catalog.map(toCatalogItemInput) };
  const cooking = buildContext(buildEngineInput(model, p, today)).cookingAvailable;
  const fixed = new Set(targets.filter((x) => x.t.isOverride).map((x) => x.t.slug));
  const stockLines = (evacuation: boolean) => {
    const input = { ...base, evacuation };
    return coverFoodGaps(computeStock({ ...input, targets: targets.map((x) => x.t), stoveValveType: model.household.stoveValveType }), { ...input, cooking, fixed });
  };
  const lines = stockLines(p.evacuation);
  // Aynı hedefler evdeki bütün stokla: çantada olmayan ama evde bulunanlar
  const homeGap = p.evacuation && lines.some((l) => l.gap > 0) ? new Map(stockLines(false).map((l) => [l.slug, l.gap])) : null;
  const meta = new Map(targets.map((x) => [x.entry.item.slug, x]));
  const enriched = lines.map((line) => {
    const m = meta.get(line.slug);
    return {
      ...line,
      isOverride: m?.t.isOverride ?? false,
      computedQuantity: m?.t.computedQuantity ?? line.target.quantity,
      catalogItemId: m?.entry.item.id ?? "",
      atHome: line.gap > 0 && homeGap?.get(line.slug) === 0,
    };
  });
  return { plan: p, lines: enriched, score: computeScore(lines, model.params) };
}

/** Stok hesabına giren lotlar (tüketilmiş/atılmış/bağışlanmış hariç). */
export async function loadStockLots(db: Db, model: HouseholdModel): Promise<LotInput[]> {
  const [rows, facts] = await Promise.all([
    db
      .select({ lot, product })
      .from(lot)
      .leftJoin(product, eq(product.id, lot.productId))
      .where(and(eq(lot.householdId, model.household.id), inArray(lot.status, ["active", "opened", "in_bag"]))),
    loadFoodFacts(db, model.household.id),
  ]);
  return rows
    .map(({ lot: l, product: pr }) => {
      const entry = model.byId.get(l.catalogItemId);
      if (!entry) return null;
      const input: LotInput = {
        id: l.id,
        slug: entry.item.slug,
        quantity: l.quantity,
        unit: l.unit,
        status: l.status,
        dateType: l.dateType,
        expiresOn: l.expiresOn,
        openedOn: l.openedOn,
        useWithinDaysAfterOpen: l.useWithinDaysAfterOpen,
        product: pr ? { packSize: pr.packSize, packUnit: pr.packUnit, kcalPerPack: pr.kcalPerPack } : null,
        locationId: l.locationId,
        needsCheck: l.needsCheck,
        valveType: pr?.valveType ?? null,
      };
      const names = { product: pr ? [pr.brand, pr.name].filter(Boolean).join(" ") : null, receipt: receiptTextOf(l.note) };
      return withFoodPack(input, entry.item, names, facts);
    })
    .filter((x): x is LotInput => x !== null);
}
