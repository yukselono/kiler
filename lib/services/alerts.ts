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
  type ReconcileMatch,
  reconcile,
  type TargetDiff,
  toAlertFields,
} from "@/lib/alerts";
import { todayInTz } from "@/lib/dates";
import type { Db } from "@/lib/db/client";
import {
  type AlertRow,
  alert,
  type CatalogItem,
  catalogItem,
  check,
  household,
  location,
  lot,
  orderLine,
  orders,
  product,
  scoreSnapshot,
  type TargetRow,
} from "@/lib/db/schema";
import { checkKindLabel } from "@/lib/i18n/tr";
import { productTitle } from "@/lib/inventory/title";
import { safeErrorMessage } from "@/lib/observability";
import { activePlans, type HouseholdModel, loadHouseholdModel } from "./model";
import { findProvince } from "@/data/provinces.tr";
import { loadAlertQuakes } from "./quake";
import { loadUseRates } from "./use-rates";
import { getHouseholdForecast } from "./weather";
import { computePlanStock, getPlanStock, loadStockLots, loadTargetRows, type PlanStock, recomputeTargets } from "./targets";

const ACTIVE = ["active", "opened", "in_bag"] as const;

export async function buildAlertState(
  db: Db,
  model: HouseholdModel,
  today: string,
  stocks?: PlanStock[],
  now: Date = new Date(),
): Promise<AlertState> {
  const hh = model.household;
  const householdId = hh.id;
  const quakesPromise = loadAlertQuakes(db, hh, now);
  // Hava tahmini önbellekten (günlük işte çekilir); okunamazsa hava kuralları atlanır.
  const forecastPromise = getHouseholdForecast(db, hh, today).catch(() => null);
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
    name: p ? productTitle(p) || item.name : item.name,
    category: item.category,
    quantity: l.quantity,
    unit: l.unit,
    kcalPerPack: p?.kcalPerPack ?? item.kcalPerPack,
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
      current: line.current + (line.covered ?? 0),
      unit: line.target.unit,
      ratio: line.ratio,
      stockNote: line.stockNote ?? null,
      evacuation: s.plan.evacuation,
      atHome: line.atHome,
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

  const [forecast, quakes, useRates] = await Promise.all([forecastPromise, quakesPromise, loadUseRates(db, householdId)]);
  return {
    household: {
      seasonWinterStart: hh.seasonWinterStart,
      seasonSummerStart: hh.seasonSummerStart,
      timezone: hh.timezone,
      createdOn: todayInTz(hh.timezone, hh.createdAt),
    },
    weather: forecast ? { days: forecast.days, place: findProvince(hh.city)?.name ?? null } : null,
    people: model.people.map((p) => ({
      id: p.id,
      nickname: p.nickname,
      birthDate: p.birthDate,
      usesDiapers: p.usesDiapers,
      infantFeeding: p.infantFeeding,
      formulaMlPerDay: p.formulaMlPerDay,
      pregnancyDue: p.pregnancyDue,
      breastfeedingForPersonId: p.breastfeedingForPersonId,
      diaperSize: p.diaperSize,
    })),
    pets: model.pets,
    useRates,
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
    quakes,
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
 * `globalCatalog`: günlük işin bir kez okuduğu genel katalog (verilmezse hane modeliyle birlikte okunur).
 */
export async function evaluateHousehold(
  db: Db,
  householdId: string,
  opts: { today?: string; now?: Date; recompute?: boolean; globalCatalog?: CatalogItem[] } = {},
): Promise<EvaluateResult> {
  const now = opts.now ?? new Date();
  // Hedefler modelin parçası değildir (ayrı okunur): yeniden hesaplamadan sonra modeli yeniden yüklemek gerekmez.
  const model = await loadHouseholdModel(db, householdId, { globalItems: opts.globalCatalog });
  const tz = model.household.timezone;
  const today = opts.today ?? todayInTz(tz, now);
  const plans = activePlans(model);
  const planIds = plans.map((p) => p.id);

  // 1) Hedefleri yeniden hesapla (elle değerler korunur) ve farkları topla.
  let diffs: TargetDiff[] = [];
  let targetRows: TargetRow[];
  if (opts.recompute !== false) {
    const before = await loadTargetRows(db, planIds);
    await recomputeTargets(db, householdId, { today, model });
    targetRows = await loadTargetRows(db, planIds);
    diffs = diffTargets(model, targetMap(before), targetMap(targetRows));
  } else {
    targetRows = await loadTargetRows(db, planIds);
  }

  // 2) Stok ve skor (lotlar planlar için bir kez okunur); günlük skor anlık görüntüsü.
  const stockLots = plans.length ? await loadStockLots(db, model) : [];
  const stocks = plans.map((p) => computePlanStock(model, p, today, targetRows, stockLots));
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
  const state = await buildAlertState(db, model, today, stocks, now);
  const candidates = evaluate(state, today).map((c) =>
    c.rule === "AGE_MILESTONE" ? { ...c, payload: { ...(c.payload as MilestonePayload), targetDiffs: diffs } } : c,
  ) as AlertCandidate[];

  const existing = await db.select().from(alert).where(eq(alert.householdId, householdId));
  const r = reconcile<AlertRow>(existing, candidates, now);

  await db.transaction(async (tx) => {
    if (r.create.length) {
      for (const chunk of chunks(r.create, 200)) {
        await tx
          .insert(alert)
          .values(chunk.map((c) => ({ ...toAlertFields(c, now, tz), householdId, state: "open" as const, firstSeenAt: now, lastSeenAt: now })))
          .onConflictDoNothing();
      }
    }
    for (const { alert: a, candidate: c } of [...r.reopen, ...r.unsnooze]) {
      const f = toAlertFields(c, now, tz);
      await tx
        .update(alert)
        // Yeni dönem: firstSeenAt sıfırlanır, böylece dağıtıcı bu uyarıyı yeniden gönderebilir.
        .set({ ...f, state: "open", resolvedAt: null, snoozeUntil: null, firstSeenAt: now, lastSeenAt: now })
        .where(eq(alert.id, a.id));
    }
    await touchAlerts(tx, r.touch, now, tz);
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

/**
 * Süren uyarılar (touch): içeriği değişenler tek bir `UPDATE … FROM (VALUES …)` ile, değişmeyenlerin yalnızca
 * `last_seen_at`'i tek bir `UPDATE … WHERE id IN (…)` ile güncellenir (uyarı başına ayrı sorgu yok).
 */
async function touchAlerts(tx: Db, touch: ReconcileMatch<AlertRow>[], now: Date, tz: string) {
  if (!touch.length) return;
  const changed: { id: string; f: ReturnType<typeof toAlertFields> }[] = [];
  const unchanged: string[] = [];
  for (const { alert: a, candidate: c } of touch) {
    const f = toAlertFields(c, now, tz);
    const same =
      a.title === f.title && a.severity === f.severity && a.channel === f.channel && stableJson(a.payload) === stableJson(f.payload);
    if (same) unchanged.push(a.id);
    else changed.push({ id: a.id, f });
  }
  const seenAt = now.toISOString();
  for (const chunk of chunks(changed, 500)) {
    const values = sql.join(
      chunk.map(({ id, f }) => sql`(${id}::uuid, ${f.title}::text, ${JSON.stringify(f.payload)}::jsonb, ${f.severity}::text, ${f.channel}::text)`),
      sql`, `,
    );
    await tx.execute(sql`
      update ${alert} as a
      set title = v.title, payload = v.payload, severity = v.severity, channel = v.channel, last_seen_at = ${seenAt}::timestamptz
      from (values ${values}) as v(id, title, payload, severity, channel)
      where a.id = v.id`);
  }
  for (const chunk of chunks(unchanged, 1000)) {
    await tx.update(alert).set({ lastSeenAt: now }).where(inArray(alert.id, chunk));
  }
}

function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Anahtar sırasından bağımsız JSON (jsonb anahtarları yeniden sıralar). */
function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : v,
  );
}

/** Son değerlendirmeden sonra stok değişti mi? Her değerlendirme süren uyarıların `last_seen_at`ini yazar. */
async function stockChangedSinceEvaluation(db: Db, householdId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: lot.id })
    .from(lot)
    .where(
      and(
        eq(lot.householdId, householdId),
        sql`${lot.updatedAt} > coalesce((select max(${alert.lastSeenAt}) from ${alert} where ${alert.householdId} = ${householdId}), '-infinity')`,
      ),
    )
    .limit(1);
  return !!row;
}

/** Pano ve Uyarılar açılışında: bugün henüz değerlendirilmediyse ya da stok değiştiyse değerlendir (e-posta göndermez). */
export async function ensureEvaluatedToday(db: Db, householdId: string, lastEvaluatedOn: string | null, today: string) {
  try {
    if (lastEvaluatedOn === today && !(await stockChangedSinceEvaluation(db, householdId))) return false;
    await evaluateHousehold(db, householdId, { today });
    return true;
  } catch (err) {
    console.error("[uyarılar] değerlendirme başarısız:", safeErrorMessage(err));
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

function targetMap(rows: TargetRow[]) {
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
