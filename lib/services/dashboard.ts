/** Pano verisi (SPEC §5.13): skorlar, "bu hafta" kartları, mevsim, 12 aylık tarih çizelgesi, harcama. */
import { and, asc, desc, eq, gte, inArray, isNotNull, lte } from "drizzle-orm";
import { isBuyable } from "@/lib/catalog/buyable";
import { addDays, annualDate, monthKey, parseIso } from "@/lib/dates";
import type { Db } from "@/lib/db/client";
import { catalogItem, check, location, lot, orderLine, orders, product, scoreSnapshot } from "@/lib/db/schema";
import { checkKindLabel } from "@/lib/i18n/tr";
import { dateStatus, daysLeft, effectiveExpiry } from "@/lib/inventory/status";
import { openAlerts } from "./alerts";
import { activePlans, loadHouseholdModel, primaryPlan } from "./model";
import { getPlanStock } from "./targets";

const ACTIVE = ["active", "opened", "in_bag"] as const;
const SEVERITY_ORDER = { critical: 0, high: 1, medium: 2, low: 3 } as const;

export type SeasonKind = "winter" | "summer";

export function seasonInfo(today: string, winterStart: string, summerStart: string) {
  const { y } = parseIso(today);
  const boundaries: { date: string; season: SeasonKind }[] = [];
  for (const year of [y - 1, y, y + 1]) {
    boundaries.push({ date: annualDate(winterStart, year), season: "winter" });
    boundaries.push({ date: annualDate(summerStart, year), season: "summer" });
  }
  boundaries.sort((a, b) => a.date.localeCompare(b.date));
  const past = boundaries.filter((b) => b.date <= today);
  const current = past[past.length - 1];
  const next = boundaries.find((b) => b.date > today)!;
  const daysToNext = Math.round((Date.parse(next.date) - Date.parse(today)) / 86_400_000);
  return { current: current.season, currentSince: current.date, next: next.season, nextDate: next.date, daysToNext };
}

export async function getDashboard(db: Db, householdId: string, today: string) {
  const model = await loadHouseholdModel(db, householdId);
  const plans = activePlans(model);
  const primary = primaryPlan(model);
  const stocks = await Promise.all(plans.map((p) => getPlanStock(db, model, p, today)));
  const primaryStock = stocks.find((s) => s.plan.id === primary?.id) ?? stocks[0] ?? null;

  const [lotRows, checkRows, spendRows, history, alerts] = await Promise.all([
    db
      .select({ lot, item: catalogItem, product, location })
      .from(lot)
      .innerJoin(catalogItem, eq(catalogItem.id, lot.catalogItemId))
      .leftJoin(product, eq(product.id, lot.productId))
      .leftJoin(location, eq(location.id, lot.locationId))
      .where(and(eq(lot.householdId, householdId), inArray(lot.status, [...ACTIVE]))),
    db
      .select({ check, item: catalogItem, location, lot })
      .from(check)
      .leftJoin(catalogItem, eq(catalogItem.id, check.catalogItemId))
      .leftJoin(location, eq(location.id, check.locationId))
      .leftJoin(lot, eq(lot.id, check.lotId))
      .where(and(eq(check.householdId, householdId), isNotNull(check.nextDueOn), lte(check.nextDueOn, addDays(today, 7))))
      .orderBy(asc(check.nextDueOn)),
    db
      .select({ amount: orderLine.amount, category: catalogItem.category, orderedOn: orders.orderedOn })
      .from(orderLine)
      .innerJoin(orders, eq(orders.id, orderLine.orderId))
      .leftJoin(catalogItem, eq(catalogItem.id, orderLine.catalogItemId))
      .where(and(eq(orders.householdId, householdId), isNotNull(orderLine.amount))),
    primaryStock
      ? db
          .select()
          .from(scoreSnapshot)
          .where(
            and(
              eq(scoreSnapshot.householdId, householdId),
              eq(scoreSnapshot.planId, primaryStock.plan.id),
              gte(scoreSnapshot.on, addDays(today, -90)),
            ),
          )
          .orderBy(desc(scoreSnapshot.on))
          .limit(60)
      : Promise.resolve([]),
    openAlerts(db, householdId),
  ]);

  const lotView = lotRows.map(({ lot: l, item, product: p, location: loc }) => ({
    id: l.id,
    title: p ? [p.brand, p.name].filter(Boolean).join(" ") || item.name : item.name,
    itemName: item.name,
    locationName: loc?.name ?? null,
    quantity: l.quantity,
    unit: l.unit,
    dateType: l.dateType,
    datePrecision: l.datePrecision,
    status: l.status,
    expiry: effectiveExpiry(l),
    daysLeft: daysLeft(l, today),
    dateStatus: dateStatus(l, today),
  }));

  const expiring = lotView
    .filter((l) => l.daysLeft !== null && l.daysLeft >= 0 && l.daysLeft <= 30)
    .sort((a, b) => (a.daysLeft ?? 0) - (b.daysLeft ?? 0));
  const expired = lotView.filter((l) => l.daysLeft !== null && l.daysLeft < 0).sort((a, b) => (a.daysLeft ?? 0) - (b.daysLeft ?? 0));

  // 12 aylık çizelge: bu aydan başlayarak her ay kaç lotun tarihi doluyor.
  const months: { key: string; count: number; critical: number }[] = [];
  const { y, m } = parseIso(today);
  for (let i = 0; i < 12; i++) {
    const mm = ((m - 1 + i) % 12) + 1;
    const yy = y + Math.floor((m - 1 + i) / 12);
    months.push({ key: `${yy}-${String(mm).padStart(2, "0")}`, count: 0, critical: 0 });
  }
  const monthIdx = new Map(months.map((mo, i) => [mo.key, i]));
  for (const l of lotRows) {
    const exp = effectiveExpiry(l.lot);
    if (!exp) continue;
    const i = monthIdx.get(monthKey(exp));
    if (i === undefined) continue;
    months[i].count++;
    if (l.item.defaultPriority === "kritik") months[i].critical++;
  }

  const checks = checkRows.map(({ check: c, item, location: loc, lot: l }) => ({
    id: c.id,
    kind: c.kind,
    label: checkKindLabel[c.kind],
    subject: item?.name ?? loc?.name ?? (l ? "Lot" : null),
    nextDueOn: c.nextDueOn as string,
    overdue: (c.nextDueOn as string) < today,
    lotId: c.lotId,
  }));

  const criticalGaps = (primaryStock?.lines ?? [])
    .filter((l) => l.target.priority === "kritik" && l.gap > 0)
    .map((l) => ({
      catalogItemId: l.catalogItemId,
      // Nakit, belge kopyası gibi hazırlanan kalemler eksik görünür ama listeye eklenmez
      buyable: (() => {
        const item = model.byId.get(l.catalogItemId)?.item;
        return item ? isBuyable(item, l.target.priority) : false;
      })(),
      planId: primaryStock!.plan.id,
      name: model.bySlug.get(l.slug)?.item.name ?? l.slug,
      category: model.bySlug.get(l.slug)?.item.category ?? "",
      gap: l.gap,
      unit: l.target.unit,
      pack: l.target.pack ?? null,
      ratio: l.ratio,
    }))
    .sort((a, b) => a.ratio - b.ratio);

  const spending = new Map<string, number>();
  let spendTotal = 0;
  for (const r of spendRows) {
    const amount = r.amount ?? 0;
    spendTotal += amount;
    const cat = r.category ?? "Diğer";
    spending.set(cat, (spending.get(cat) ?? 0) + amount);
  }

  const sortedAlerts = alerts.sort(
    (a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || b.lastSeenAt.getTime() - a.lastSeenAt.getTime(),
  );

  return {
    model,
    primaryStock,
    otherStocks: stocks.filter((s) => s !== primaryStock),
    lotCount: lotRows.length,
    expiring,
    expired,
    months,
    checks,
    criticalGaps,
    spending: [...spending.entries()].sort((a, b) => b[1] - a[1]),
    spendTotal,
    history: history.reverse(),
    alerts: sortedAlerts,
    season: seasonInfo(today, model.household.seasonWinterStart, model.household.seasonSummerStart),
  };
}

export type Dashboard = Awaited<ReturnType<typeof getDashboard>>;
