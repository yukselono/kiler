/** Pano verisi (SPEC §5.13): skorlar, "bu hafta" kartları, mevsim, tarih çizelgesi, harcama. */
import { and, asc, desc, eq, gt, gte, inArray, isNotNull, lte, or } from "drizzle-orm";
import { isBuyable } from "@/lib/catalog/buyable";
import { addDays, annualDate, parseIso } from "@/lib/dates";
import type { Db } from "@/lib/db/client";
import { alert, catalogItem, check, location, lot, orderLine, orders, product, scoreSnapshot } from "@/lib/db/schema";
import { productTitle } from "@/lib/inventory/title";
import { receiptTextOf } from "@/lib/paste/match";
import { checkKindLabel } from "@/lib/i18n/tr";
import { dateStatus, daysLeft, effectiveExpiry } from "@/lib/inventory/status";
import { buildUsePlan } from "@/lib/inventory/use-plan";
import { openAlerts } from "./alerts";
import { activePlans, loadHouseholdModel, primaryPlan } from "./model";
import { getPlanStock } from "./targets";
import { loadUseRates, planSettingsOf } from "./use-rates";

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

  const [useRates, lotRows, checkRows, spendRows, history, alerts, closedAlerts] = await Promise.all([
    loadUseRates(db, householdId),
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
    db
      .select({ subjectId: alert.subjectId })
      .from(alert)
      .where(
        and(
          eq(alert.householdId, householdId),
          inArray(alert.rule, ["USE_SOON", "EXPIRY_SOON"]),
          or(eq(alert.state, "acknowledged"), and(eq(alert.state, "snoozed"), gt(alert.snoozeUntil, new Date()))),
        ),
      ),
  ]);

  const lotView = lotRows.map(({ lot: l, item, product: p, location: loc }) => ({
    id: l.id,
    title: p ? productTitle(p) || item.name : item.name,
    itemName: item.name,
    /** Ürünü belli olmayan kayıtta fişteki ad: aynı kalemin kayıtları ayırt edilsin */
    receiptText: p ? null : receiptTextOf(l.note),
    locationName: loc?.name ?? null,
    quantity: l.quantity,
    unit: l.unit,
    dateType: l.dateType,
    datePrecision: l.datePrecision,
    status: l.status as (typeof ACTIVE)[number],
    expiry: effectiveExpiry(l),
    daysLeft: daysLeft(l, today),
    dateStatus: dateStatus(l, today),
  }));

  const expired = lotView.filter((l) => l.daysLeft !== null && l.daysLeft < 0).sort((a, b) => (a.daysLeft ?? 0) - (b.daysLeft ?? 0));

  // Tarih çizelgesi ve tüketim planı (SPEC §5.21): USE_SOON uyarısıyla aynı hesap.
  const hidden = new Set(closedAlerts.map((a) => a.subjectId));
  const lotById = new Map(lotRows.map((r) => [r.lot.id, r]));
  const viewById = new Map(lotView.map((l) => [l.id, l]));
  const timeline = buildUsePlan(
    lotRows.map(({ lot: l, item, product: p }) => ({
      id: l.id,
      slug: item.slug,
      name: viewById.get(l.id)?.title ?? item.name,
      category: item.category,
      quantity: l.quantity,
      unit: l.unit,
      kcalPerPack: p?.kcalPerPack ?? item.kcalPerPack,
      dateType: l.dateType,
      expiry: effectiveExpiry(l),
    })),
    today,
    planSettingsOf(model, today, useRates),
  ).map((e) => {
    const { lot: l } = lotById.get(e.lotId)!;
    return {
      ...e,
      title: viewById.get(e.lotId)?.title ?? "",
      locationName: viewById.get(e.lotId)?.locationName ?? null,
      status: l.status as (typeof ACTIVE)[number],
      catalogItemId: l.catalogItemId,
      quantity: l.quantity,
      unit: l.unit,
      // Açılmış lotta sınır gün hassasiyetindedir
      datePrecision: e.expiry === l.expiresOn ? l.datePrecision : ("day" as const),
      /** "Gördüm" denmiş ya da ertelenmiş uyarı */
      hidden: hidden.has(e.lotId),
    };
  });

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
    lotById: viewById,
    expired,
    timeline,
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
