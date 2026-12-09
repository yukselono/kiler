/**
 * Uyarı katmanının veritabanı çalıştırıcısı (SPEC §7).
 *
 *   evaluateHousehold: hedefleri yeniden hesaplar (yaş/mevsim değişir), hane verisini `AlertState`'e çevirir,
 *   `evaluate` ile adayları üretir ve `reconcile` sonucunu `alert` tablosuna uygular. E-posta göndermez
 *   (gönderim: lib/services/notify.ts). Pano ilk açılışta da çağırır; böylece cron olmadan da uyarılar görünür.
 */
import { and, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import {
  type AlertCandidate,
  type AlertCheck,
  type AlertLot,
  type AlertOrderLine,
  type AlertState,
  type AlertStockLine,
  evaluate,
  type MilestonePayload,
  reconcile,
  type TargetDiff,
  toAlertFields,
} from "@/lib/alerts";
import { todayInTz } from "@/lib/dates";
import type { Db } from "@/lib/db/client";
import {
  type AlertRow,
  alert,
  catalogItem,
  check,
  household,
  location,
  lot,
  orderLine,
  orders,
  product,
  scoreSnapshot,
  target,
} from "@/lib/db/schema";
import { checkKindLabel } from "@/lib/i18n/tr";
import { activePlans, type HouseholdModel, loadHouseholdModel } from "./model";
import { getPlanStock, type PlanStock, recomputeTargets } from "./targets";

const ACTIVE = ["active", "opened", "in_bag"] as const;

export async function buildAlertState(
  db: Db,
  model: HouseholdModel,
  today: string,
  stocks?: PlanStock[],
): Promise<AlertState> {
  const hh = model.household;
  const householdId = hh.id;
  const [locs, lotRows, checkRows, orderRows] = await Promise.all([
    db.select().from(location).where(eq(location.householdId, householdId)),
    db
      .select({ lot, item: catalogItem, product })
      .from(lot)
      .innerJoin(catalogItem, eq(catalogItem.id, lot.catalogItemId))
      .leftJoin(product, eq(product.id, lot.productId))
      .where(and(eq(lot.householdId, householdId), inArray(lot.status, [...ACTIVE]))),
    db.select().from(check).where(eq(check.householdId, householdId)),
    db
      .select({ line: orderLine, order: orders })
      .from(orderLine)
      .innerJoin(orders, eq(orders.id, orderLine.orderId))
      .where(and(eq(orders.householdId, householdId), ne(orders.status, "cancelled"), isNull(orderLine.receivedOn))),
  ]);
  const locName = new Map(locs.map((l) => [l.id, l.name]));

  const lots: AlertLot[] = lotRows.map(({ lot: l, item, product: p }) => ({
    id: l.id,
    slug: item.slug,
    name: p ? [p.brand, p.name].filter(Boolean).join(" ") || item.name : item.name,
    category: item.category,
    quantity: l.quantity,
    unit: l.unit,
    status: l.status,
    dateType: l.dateType,
    expiresOn: l.expiresOn,
    datePrecision: l.datePrecision,
    openedOn: l.openedOn,
    useWithinDaysAfterOpen: l.useWithinDaysAfterOpen,
    createdOn: todayInTz(hh.timezone, l.createdAt),
    locationId: l.locationId,
    locationName: l.locationId ? (locName.get(l.locationId) ?? null) : null,
    sensitivities: item.sensitivities,
    maxStorageC: item.maxStorageC,
    needsDate: item.dateTypeDefault !== "none",
  }));
  const lotName = new Map(lots.map((l) => [l.id, l.name]));
  const itemName = new Map(model.catalog.map((c) => [c.item.id, c.item.name]));

  const planStocks = stocks ?? (await Promise.all(activePlans(model).map((p) => getPlanStock(db, model, p, today))));
  const stockLines: AlertStockLine[] = planStocks.flatMap((s) =>
    s.lines.map((line) => ({
      planId: s.plan.id,
      planName: s.plan.name,
      slug: line.slug,
      name: model.bySlug.get(line.slug)?.item.name ?? line.slug,
      priority: line.target.priority,
      quantity: line.target.quantity,
      current: line.current,
      unit: line.target.unit,
      ratio: line.ratio,
      stockNote: line.stockNote ?? null,
    })),
  );

  const checks: AlertCheck[] = checkRows.map((c) => {
    const subject =
      (c.lotId && lotName.get(c.lotId)) ||
      (c.catalogItemId && itemName.get(c.catalogItemId)) ||
      (c.locationId && locName.get(c.locationId)) ||
      null;
    return {
      id: c.id,
      kind: c.kind,
      label: subject ? `${subject}: ${checkKindLabel[c.kind].toLocaleLowerCase("tr")}` : checkKindLabel[c.kind],
      nextDueOn: c.nextDueOn,
      lastDoneOn: c.lastDoneOn,
      lotId: c.lotId,
      locationId: c.locationId,
    };
  });

  const orderLines: AlertOrderLine[] = orderRows.map(({ line, order }) => ({
    id: line.id,
    orderId: order.id,
    title: line.title,
    eta: line.eta,
    receivedOn: line.receivedOn,
    orderStatus: order.status,
    site: order.site,
    orderNo: order.orderNo,
  }));

  return {
    household: { seasonWinterStart: hh.seasonWinterStart, seasonSummerStart: hh.seasonSummerStart, timezone: hh.timezone },
    people: model.people.map((p) => ({
      id: p.id,
      nickname: p.nickname,
      birthDate: p.birthDate,
      usesDiapers: p.usesDiapers,
      infantFeeding: p.infantFeeding,
    })),
    locations: locs.map((l) => ({
      id: l.id,
      name: l.name,
      heated: l.heated,
      winterMinC: l.winterMinC,
      summerMaxC: l.summerMaxC,
      sunlight: l.sunlight,
      humidity: l.humidity,
      floorLevelOpen: l.floorLevelOpen,
      childLock: l.childLock,
      isHigh: l.isHigh,
    })),
    lots,
    stockLines,
    checks,
    orderLines,
    params: model.params,
  };
}

export interface EvaluateResult {
  created: number;
  reopened: number;
  resolved: number;
  touched: number;
  candidates: AlertCandidate[];
  stocks: PlanStock[];
}

/**
 * Haneyi değerlendirir ve uyarı tablosunu günceller.
 * `recompute` (varsayılan açık): önce hedefleri yeniden hesaplar; yaş kilometre taşında hedef farkları yüke yazılır.
 */
export async function evaluateHousehold(
  db: Db,
  householdId: string,
  opts: { today?: string; now?: Date; recompute?: boolean } = {},
): Promise<EvaluateResult> {
  const now = opts.now ?? new Date();
  let model = await loadHouseholdModel(db, householdId);
  const tz = model.household.timezone;
  const today = opts.today ?? todayInTz(tz, now);

  // 1) Hedefleri yeniden hesapla (elle değerler korunur) ve farkları topla.
  let diffs: TargetDiff[] = [];
  if (opts.recompute !== false) {
    const before = await targetSnapshot(db, model);
    await recomputeTargets(db, householdId, { today, model });
    model = await loadHouseholdModel(db, householdId);
    const after = await targetSnapshot(db, model);
    diffs = diffTargets(model, before, after);
  }

  // 2) Stok ve skor; günlük skor anlık görüntüsü.
  const stocks = await Promise.all(activePlans(model).map((p) => getPlanStock(db, model, p, today)));
  if (stocks.length) {
    await db
      .insert(scoreSnapshot)
      .values(stocks.map((s) => ({ householdId, planId: s.plan.id, on: today, score: s.score.score, criticalScore: s.score.criticalScore })))
      .onConflictDoUpdate({
        target: [scoreSnapshot.householdId, scoreSnapshot.planId, scoreSnapshot.on],
        set: { score: sqlExcluded("score"), criticalScore: sqlExcluded("critical_score") },
      });
  }

  // 3) Kurallar.
  const state = await buildAlertState(db, model, today, stocks);
  const candidates = evaluate(state, today).map((c) =>
    c.rule === "AGE_MILESTONE" ? { ...c, payload: { ...(c.payload as MilestonePayload), targetDiffs: diffs } } : c,
  ) as AlertCandidate[];

  const existing = await db.select().from(alert).where(eq(alert.householdId, householdId));
  const r = reconcile<AlertRow>(existing, candidates, now);

  await db.transaction(async (tx) => {
    for (const c of r.create) {
      await tx
        .insert(alert)
        .values({ ...toAlertFields(c, now, tz), householdId, state: "open", firstSeenAt: now, lastSeenAt: now })
        .onConflictDoNothing();
    }
    for (const { alert: a, candidate: c } of [...r.reopen, ...r.unsnooze]) {
      const f = toAlertFields(c, now, tz);
      await tx
        .update(alert)
        // Yeni dönem: firstSeenAt sıfırlanır, böylece dağıtıcı bu uyarıyı yeniden gönderebilir.
        .set({ ...f, state: "open", resolvedAt: null, snoozeUntil: null, firstSeenAt: now, lastSeenAt: now })
        .where(eq(alert.id, a.id));
    }
    for (const { alert: a, candidate: c } of r.touch) {
      const f = toAlertFields(c, now, tz);
      await tx
        .update(alert)
        .set({ title: f.title, payload: f.payload, severity: f.severity, channel: f.channel, lastSeenAt: now })
        .where(eq(alert.id, a.id));
    }
    if (r.resolve.length) {
      await tx
        .update(alert)
        .set({ state: "resolved", resolvedAt: now })
        .where(inArray(alert.id, r.resolve.map((a) => a.id)));
    }
    await tx.update(household).set({ lastEvaluatedOn: today }).where(eq(household.id, householdId));
  });

  return {
    created: r.create.length,
    reopened: r.reopen.length + r.unsnooze.length,
    resolved: r.resolve.length,
    touched: r.touch.length,
    candidates,
    stocks,
  };
}

/** Pano açılışında: bugün henüz değerlendirilmediyse değerlendir (e-posta göndermez). */
export async function ensureEvaluatedToday(db: Db, householdId: string, lastEvaluatedOn: string | null, today: string) {
  if (lastEvaluatedOn === today) return false;
  try {
    await evaluateHousehold(db, householdId, { today });
    return true;
  } catch (err) {
    console.error("[uyarılar] değerlendirme başarısız:", err);
    return false;
  }
}

export async function openAlerts(db: Db, householdId: string, now = new Date()) {
  const rows = await db
    .select()
    .from(alert)
    .where(and(eq(alert.householdId, householdId), inArray(alert.state, ["open", "notified", "snoozed"])));
  return rows.filter((a) => a.state !== "snoozed" || (a.snoozeUntil != null && a.snoozeUntil <= now));
}

/* ------------------------------------------------------------------ */

async function targetSnapshot(db: Db, model: HouseholdModel) {
  const planIds = activePlans(model).map((p) => p.id);
  if (!planIds.length) return new Map<string, { quantity: number; unit: string }>();
  const rows = await db.select().from(target).where(inArray(target.planId, planIds));
  return new Map(rows.map((r) => [`${r.planId}|${r.catalogItemId}`, { quantity: r.quantity, unit: r.unit }]));
}

function diffTargets(
  model: HouseholdModel,
  before: Map<string, { quantity: number; unit: string }>,
  after: Map<string, { quantity: number; unit: string }>,
): TargetDiff[] {
  const planName = new Map(model.plans.map((p) => [p.id, p.name]));
  const out: TargetDiff[] = [];
  for (const [key, a] of after) {
    const b = before.get(key);
    const from = b?.quantity ?? 0;
    if (Math.abs(from - a.quantity) < 1e-9) continue;
    const [planId, itemId] = key.split("|");
    const entry = model.byId.get(itemId);
    if (!entry) continue;
    out.push({ planId, planName: planName.get(planId) ?? null, slug: entry.item.slug, name: entry.item.name, from, to: a.quantity, unit: a.unit });
  }
  for (const [key, b] of before) {
    if (after.has(key)) continue;
    const [planId, itemId] = key.split("|");
    const entry = model.byId.get(itemId);
    if (!entry) continue;
    out.push({ planId, planName: planName.get(planId) ?? null, slug: entry.item.slug, name: entry.item.name, from: b.quantity, to: 0, unit: b.unit });
  }
  return out.slice(0, 20);
}

function sqlExcluded(column: string) {
  return sql.raw(`excluded.${column}`);
}
