/**
 * Bütçeyle tamamlama planı (veritabanı tarafı): plan eksikleri, fiyatlar ve aylık bütçe → lib/plan/budget.ts.
 *
 * Fiyat kaynakları (sırayla):
 * 1. Bu kalem için girilmiş son sipariş satırının tutarı (iptal edilmemiş sipariş; tutar satır toplamıdır).
 *    Listeden oluşturulan satırların başlığındaki "(12 L)" / "(3 paket)" miktarı birim fiyata çevrilir.
 * 2. Hanenin bu kalem için girdiği tahmini fiyat (catalog_pref.price_estimate; bir satın alma birimi için).
 * 3. Katalogda varsayılan fiyat yok: fiyatı bilinmeyen kalemler "fiyat bilinmiyor" olarak ayrı listelenir.
 */
import { and, desc, eq, gt, inArray, isNotNull, ne, sql } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { catalogPref, household, orderLine, orders, type Plan } from "@/lib/db/schema";
import type { PackInfo } from "@/lib/engine/types";
import { convertUnit } from "@/lib/engine/units";
import { formatNumber } from "@/lib/i18n/tr";
import { gapToListInput } from "@/lib/list-input";
import { type BudgetLine, type BudgetMonth, type BudgetPlan, planBudget } from "@/lib/plan/budget";
import type { ListAddInput } from "./list";
import type { HouseholdModel } from "./model";
import { getPlanStock, type PlanStock } from "./targets";

/** Listeye eklenemeyen (yapılacak işler) ya da hekime danışılacak kalemler bütçe planına girmez. */
export function isBuyable(category: string, priority: string): boolean {
  return category !== "Yapılacak" && priority !== "doktora";
}

export interface BuyUnit {
  /** Hedef birimindeki büyüklük */
  size: number;
  label: string;
  isPack: boolean;
}

/** Satın alma birimi: paket bilgisi varsa bir paket, yoksa hedef biriminden bir tane. */
export function buyUnitOf(unit: string, pack: PackInfo | null | undefined): BuyUnit {
  if (pack && pack.size > 0 && pack.unit === unit) {
    const size = unit === "kcal" ? `≈ ${formatNumber(pack.size, 0)} kcal` : `${formatNumber(pack.size, 2)} ${unit}`;
    return { size: pack.size, label: `paket (${size})`, isPack: true };
  }
  return { size: 1, label: unit, isPack: false };
}

/** Başlığın sonundaki "(12 L)" / "(1,5 kg)" / "(3 paket)" miktarı. */
export function parseTitleQuantity(title: string): { quantity: number; unit: string } | null {
  const m = /\((\d+(?:[.,]\d+)?)\s*([^()\d\s][^()]*)\)\s*$/.exec(title.trim());
  if (!m) return null;
  const quantity = Number(m[1].replace(",", "."));
  return quantity > 0 ? { quantity, unit: m[2].trim() } : null;
}

/**
 * Sipariş satırından bir satın alma biriminin fiyatı. Satır tutarı toplamdır; listeden gelen satırda miktar başlıkta
 * yazar, elle girilen satırda adet (`quantity`) başına sayılır. Çevrilemiyorsa null.
 */
export function orderLineUnitPrice(line: { title: string; quantity: number; amount: number | null }, unit: string, buy: BuyUnit): number | null {
  if (line.amount == null || !(line.amount > 0)) return null;
  const parsed = parseTitleQuantity(line.title);
  if (parsed) {
    if (parsed.unit === "paket") return buy.isPack ? line.amount / parsed.quantity : null;
    const q = convertUnit(parsed.quantity, parsed.unit, unit);
    return q && q > 0 ? (line.amount / q) * buy.size : null;
  }
  return line.quantity > 0 ? line.amount / line.quantity : null;
}

/** Kalem başına en son fiyatlı sipariş satırı. */
export async function lastOrderLines(db: Db, householdId: string, catalogItemIds: string[]) {
  if (!catalogItemIds.length) return new Map<string, { title: string; quantity: number; amount: number | null }>();
  const rows = await db
    .select({ catalogItemId: orderLine.catalogItemId, title: orderLine.title, quantity: orderLine.quantity, amount: orderLine.amount })
    .from(orderLine)
    .innerJoin(orders, eq(orders.id, orderLine.orderId))
    .where(
      and(
        eq(orders.householdId, householdId),
        ne(orders.status, "cancelled"),
        inArray(orderLine.catalogItemId, catalogItemIds),
        isNotNull(orderLine.amount),
        gt(orderLine.amount, 0),
      ),
    )
    .orderBy(sql`${orders.orderedOn} desc nulls last`, desc(orderLine.createdAt));
  const out = new Map<string, { title: string; quantity: number; amount: number | null }>();
  for (const r of rows) if (r.catalogItemId && !out.has(r.catalogItemId)) out.set(r.catalogItemId, r);
  return out;
}

export interface HouseholdBudgetPlan {
  plan: Plan;
  monthlyBudget: number | null;
  lines: BudgetLine[];
  result: BudgetPlan | null;
  stock: PlanStock;
}

export async function getBudgetPlan(db: Db, model: HouseholdModel, p: Plan, today: string): Promise<HouseholdBudgetPlan> {
  const stock = await getPlanStock(db, model, p, today);
  const candidates = stock.lines.filter((l) => {
    const entry = model.byId.get(l.catalogItemId);
    return entry && isBuyable(entry.item.category, l.target.priority) && l.gap > 0;
  });
  const lastLines = await lastOrderLines(
    db,
    model.household.id,
    candidates.map((l) => l.catalogItemId),
  );

  const lines: BudgetLine[] = stock.lines.flatMap((l) => {
    const entry = model.byId.get(l.catalogItemId);
    if (!entry) return [];
    const buyable = isBuyable(entry.item.category, l.target.priority);
    const buy = buyUnitOf(l.target.unit, l.target.pack);
    const fromOrder = buyable && l.gap > 0 ? lastLines.get(l.catalogItemId) : undefined;
    const orderPrice = fromOrder ? orderLineUnitPrice(fromOrder, l.target.unit, buy) : null;
    const estimate = entry.pref?.priceEstimate ?? null;
    const unitPrice = orderPrice != null ? Math.round(orderPrice * 100) / 100 : estimate != null && estimate > 0 ? estimate : null;
    return [
      {
        catalogItemId: l.catalogItemId,
        name: entry.item.name,
        priority: l.target.priority,
        unit: l.target.unit,
        target: l.target.quantity,
        current: l.current,
        // Satın alınamayan kalemler skora girer ama planlanmaz.
        gap: buyable ? l.gap : 0,
        buyUnitSize: buy.size,
        buyUnitLabel: buy.label,
        unitPrice,
        priceSource: orderPrice != null ? "order" : unitPrice != null ? "estimate" : null,
      },
    ];
  });

  const monthlyBudget = model.household.monthlyBudget ?? null;
  const result =
    monthlyBudget != null && monthlyBudget > 0
      ? planBudget({ lines, monthlyBudget, startMonth: today.slice(0, 7), days: p.days, weights: model.params.score.weights })
      : null;
  return { plan: p, monthlyBudget, lines, result, stock };
}

/** Bir ayın alımlarını alışveriş listesi satırlarına çevirir (paketli gıda "paket" olarak; bkz. gapToListInput). */
export function monthListItems(month: BudgetMonth, planId: string, stock: PlanStock): ListAddInput[] {
  const byItem = new Map(stock.lines.map((l) => [l.catalogItemId, l]));
  return month.purchases.map((p) =>
    gapToListInput({ catalogItemId: p.catalogItemId, planId, gap: p.quantity, unit: p.unit, pack: byItem.get(p.catalogItemId)?.target.pack ?? null }),
  );
}

export async function setMonthlyBudget(db: Db, householdId: string, value: number | null) {
  await db.update(household).set({ monthlyBudget: value }).where(eq(household.id, householdId));
}

export async function setPriceEstimate(db: Db, householdId: string, catalogItemId: string, price: number | null) {
  await db
    .insert(catalogPref)
    .values({ householdId, catalogItemId, priceEstimate: price })
    .onConflictDoUpdate({ target: [catalogPref.householdId, catalogPref.catalogItemId], set: { priceEstimate: price, updatedAt: new Date() } });
}
