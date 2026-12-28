/** Tüketim hızı (SPEC §5.21): tüketim planının girdileri, hanenin bir ürün için girdiği hız ve lot sayfasındaki özet. */
import { and, eq, inArray } from "drizzle-orm";
import { alertParams } from "@/lib/alerts/rules/common";
import type { Db } from "@/lib/db/client";
import { catalogItem, lot, product, useRate } from "@/lib/db/schema";
import { householdUse } from "@/lib/inventory/household-use";
import { effectiveExpiry } from "@/lib/inventory/status";
import { productTitle, tidyTitle } from "@/lib/inventory/title";
import { buildUsePlan, estimatedPace, type UseLot, lotPaceOf, type UseSettings } from "@/lib/inventory/use-plan";
import { paceKey } from "@/lib/inventory/use-rate";
import { type HouseholdModel, loadHouseholdModel } from "./model";

const MONTH = 30;

/** Marka iki kez yazılmışken ("eti eti burçak") saklanan hız, ad düzeltildikten sonra da bulunsun */
const tidyKey = (key: string) => {
  const [slug, name = "", ...rest] = key.split("|");
  return [slug, tidyTitle(name), ...rest].join("|");
};

export async function loadUseRates(db: Db, householdId: string): Promise<Record<string, number>> {
  const rows = await db.select().from(useRate).where(eq(useRate.householdId, householdId));
  return Object.fromEntries(rows.map((r) => [tidyKey(r.productKey), r.perMonth]));
}

export function planSettingsOf(model: HouseholdModel, today: string, rates: Record<string, number>): UseSettings {
  const a = alertParams(model.params);
  return {
    packsPerMonth: a.usePacksPerMonth,
    marginDays: a.useMarginDays,
    use: householdUse(model.people, today, model.params, model.pets),
    formulaBoxG: model.params.food.formulaBoxG,
    rates,
  };
}

/** Lotun kaleminden stoktaki bütün lotlar (aynı ürünün sırası için) */
async function siblings(db: Db, householdId: string, lotId: string): Promise<{ lots: UseLot[]; self: UseLot } | null> {
  const [own] = await db.select({ itemId: lot.catalogItemId }).from(lot).where(and(eq(lot.id, lotId), eq(lot.householdId, householdId)));
  if (!own) return null;
  const rows = await db
    .select({ lot, item: catalogItem, product })
    .from(lot)
    .innerJoin(catalogItem, eq(catalogItem.id, lot.catalogItemId))
    .leftJoin(product, eq(product.id, lot.productId))
    .where(and(eq(lot.householdId, householdId), eq(lot.catalogItemId, own.itemId), inArray(lot.status, ["active", "opened", "in_bag"])));
  const lots = rows.map(({ lot: l, item, product: p }): UseLot => ({
    id: l.id,
    slug: item.slug,
    name: p ? productTitle(p) || item.name : item.name,
    category: item.category,
    quantity: l.quantity,
    unit: l.unit,
    kcalPerPack: p?.kcalPerPack ?? item.kcalPerPack,
    dateType: l.dateType,
    expiry: effectiveExpiry(l),
  }));
  const self = lots.find((l) => l.id === lotId);
  return self ? { lots, self } : null;
}

export interface LotUse {
  /** Ayda, `unit` cinsinden */
  perMonth: number;
  estimate: number;
  unit: string;
  custom: boolean;
  start: string;
  due: boolean;
  tooMany: boolean;
}

/** Lot sayfası: tüketilen ve tarihi geçmemiş ürünün hızı ve başlama günü; diğerlerinde null. */
export async function getLotUse(db: Db, householdId: string, lotId: string, today: string): Promise<LotUse | null> {
  const found = await siblings(db, householdId, lotId);
  if (!found) return null;
  const [model, rates] = await Promise.all([loadHouseholdModel(db, householdId), loadUseRates(db, householdId)]);
  const settings = planSettingsOf(model, today, rates);
  const entry = buildUsePlan(found.lots, today, settings).find((e) => e.lotId === lotId);
  if (entry?.kind !== "consume") return null;
  const pace = lotPaceOf(found.self, settings);
  return {
    perMonth: pace.perDay(today) * MONTH,
    estimate: estimatedPace(found.self, settings).perDay(today) * MONTH,
    unit: pace.unit,
    custom: pace.custom,
    start: entry.start,
    due: entry.due,
    tooMany: entry.tooMany,
  };
}

/** Lotun ürünü için hızı yazar; null tahmine döner. Lot bulunamazsa false. */
export async function setLotUseRate(db: Db, householdId: string, lotId: string, perMonth: number | null, today: string): Promise<boolean> {
  const found = await siblings(db, householdId, lotId);
  if (!found) return false;
  const model = await loadHouseholdModel(db, householdId);
  const { unit } = estimatedPace(found.self, planSettingsOf(model, today, {}));
  const productKey = paceKey(found.self.slug, found.self.name, unit);
  const saved = await db.select({ key: useRate.productKey }).from(useRate).where(eq(useRate.householdId, householdId));
  const old = saved.map((r) => r.key).filter((k) => tidyKey(k) === productKey && (perMonth === null || k !== productKey));
  await db.transaction(async (tx) => {
    if (old.length) await tx.delete(useRate).where(and(eq(useRate.householdId, householdId), inArray(useRate.productKey, old)));
    if (perMonth === null) return;
    await tx
      .insert(useRate)
      .values({ householdId, productKey, perMonth })
      .onConflictDoUpdate({ target: [useRate.householdId, useRate.productKey], set: { perMonth, updatedAt: new Date() } });
  });
  return true;
}
