/**
 * İçe aktarma planını veritabanına yazar (SPEC §5.11): tek işlemde (transaction)
 * hane kalemleri, tercihler (catalog_pref), hedef üstüne yazımları, lotlar, kontrol görevleri,
 * siparişler ve sipariş satırları. Sonunda içe aktarma raporu döner.
 *
 * Tekrar içe aktarmaya karşı korumalar:
 * - Yeni kalem slug'ı hanede zaten varsa o kalem kullanılır (güncellenir).
 * - İçe aktarmadan önce aktif lotu olan kaleme yeni lot açılmaz (SPEC: "işaretli ve lot yoksa").
 * - Aynı site + sipariş no (no yoksa site + tarih + satırlar) zaten kayıtlıysa sipariş atlanır.
 * - "Lotlar" sayfasındaki lot zaten kayıtlıysa yeniden açılmaz (bkz. apply-lots.ts).
 */
import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNull, or } from "drizzle-orm";
import { addDays, isValidIso } from "@/lib/dates";
import type { Db } from "@/lib/db/client";
import {
  auditLog,
  catalogItem,
  catalogPref,
  check as checkTable,
  location,
  lot,
  orderLine,
  orders,
  plan as planTable,
  target,
  type CatalogItem,
} from "@/lib/db/schema";
import { applySheetLots } from "./apply-lots";
import { normalizeForMatch, sameStorageHint } from "./mapping";
import { formatQuantityText } from "./parseQuantity";
import { IMPORT_TARGET_REASON } from "./plan";
import type { CatalogEntry, ImportMessage, ImportPlan, ImportReport, PlannedItem, PlannedOrder } from "./types";

export interface ApplyImportContext {
  householdId: string;
  /** İşlemi yapan kullanıcı (lot createdBy/updatedBy, denetim kaydı) */
  userId: string;
  /** Hedef üstüne yazımlarının yazılacağı plan (haneye ait olmalı) */
  planId: string;
  /** YYYY-MM-DD; kontrol görevlerinin ilk tarihi today + aralık */
  today: string;
  /** Yeni lotların konumu (haneye ait olmalı); yoksa konumsuz */
  defaultLocationId?: string | null;
}

/** Planlama için katalog: genel katalog + hanenin kendi kalemleri. */
export async function loadImportCatalog(db: Db, householdId: string): Promise<CatalogEntry[]> {
  const rows = await db
    .select()
    .from(catalogItem)
    .where(or(isNull(catalogItem.householdId), eq(catalogItem.householdId, householdId)))
    .orderBy(catalogItem.sort, catalogItem.name);
  return rows;
}

const ACTIVE_LOT_STATUSES = ["active", "opened", "in_bag"] as const;
const DATE_TYPES = new Set(["STT", "TETT", "SKT", "check", "none"]);
const PRECISIONS = new Set(["day", "month", "year"]);
const CHUNK = 200;

const round2 = (n: number) => Math.round(n * 100) / 100;

function chunks<T>(arr: T[], size = CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

/**
 * Yeniden içe aktarmada çoğaltmayı önleyen imza: site + sipariş no (+ iptal mi), sipariş no yoksa
 * site + tarih + satır adları. İptal satırları ayrı "İptal" siparişine bölündüğü için iptal durumu imzadadır.
 */
function orderSignature(
  o: { site: string; orderNo: string | null; orderedOn: string | null; status: string },
  titles: string[],
): string {
  const site = normalizeForMatch(o.site ?? "");
  const kind = o.status === "cancelled" ? "iptal" : "etkin";
  if (o.orderNo) return `no|${site}|${normalizeForMatch(o.orderNo)}|${kind}`;
  const t = titles.map((x) => normalizeForMatch(x)).sort().join(",");
  return `date|${site}|${o.orderedOn ?? ""}|${kind}|${t}`;
}

/**
 * Planı tek işlemde uygular. Plan, sunucuda aynı dosya ve seçeneklerle yeniden üretilmiş olmalıdır;
 * yine de slug'lar yalnızca genel katalog ve bu hanenin kalemleri içinde çözülür.
 */
export async function applyImport(db: Db, ctx: ApplyImportContext, importPlan: ImportPlan): Promise<ImportReport> {
  return db.transaction(async (tx) => applyInTransaction(tx, ctx, importPlan));
}

async function applyInTransaction(tx: Db, ctx: ApplyImportContext, importPlan: ImportPlan): Promise<ImportReport> {
  const { householdId, userId, today } = ctx;
  if (!isValidIso(today)) throw new Error(`Geçersiz tarih: ${today}`);
  const messages: ImportMessage[] = [];
  const say = (sheet: ImportMessage["sheet"], rowNumber: number | null, level: ImportMessage["level"], text: string) =>
    messages.push({ sheet, rowNumber, level, text });

  const report: ImportReport = {
    added: 0,
    matched: 0,
    skipped: 0,
    itemsCreated: 0,
    prefsUpdated: 0,
    targetsSet: 0,
    lotsCreated: 0,
    lotsSkipped: 0,
    locationsCreated: 0,
    productsCreated: 0,
    checksCreated: 0,
    ordersCreated: 0,
    ordersSkipped: 0,
    linesCreated: 0,
    ordersTotal: 0,
    messages,
  };

  /* ---- Doğrulama ---- */
  const [planRow] = await tx
    .select({ id: planTable.id })
    .from(planTable)
    .where(and(eq(planTable.id, ctx.planId), eq(planTable.householdId, householdId)));
  if (!planRow) throw new Error("Plan bulunamadı ya da bu haneye ait değil.");

  let locationId: string | null = ctx.defaultLocationId ?? null;
  if (locationId) {
    const [loc] = await tx
      .select({ id: location.id })
      .from(location)
      .where(and(eq(location.id, locationId), eq(location.householdId, householdId)));
    if (!loc) {
      say(null, null, "warning", "Seçilen konum bu haneye ait değil; lotlar konumsuz eklendi.");
      locationId = null;
    }
  }

  /* ---- Katalog ---- */
  const catalogRows = await tx
    .select()
    .from(catalogItem)
    .where(or(isNull(catalogItem.householdId), eq(catalogItem.householdId, householdId)));
  const globalBySlug = new Map<string, CatalogItem>();
  const householdBySlug = new Map<string, CatalogItem>();
  for (const r of catalogRows) (r.householdId ? householdBySlug : globalBySlug).set(r.slug, r);
  const maxSort = catalogRows.reduce((m, r) => Math.max(m, r.sort), 0);

  /* ---- Kalemler ---- */
  const resolved = new Map<string, CatalogItem>();
  let newIndex = 0;
  for (const item of importPlan.items) {
    if (item.kind === "existing") {
      const row = (item.scope === "household" ? householdBySlug : globalBySlug).get(item.slug);
      if (!row) {
        say("Liste", item.rows[0] ?? null, "warning", `Katalog kalemi bulunamadı (${item.slug}); satırlar atlandı.`);
        continue;
      }
      resolved.set(item.key, row);
      if (item.scope === "global") {
        if (await upsertPref(tx, householdId, row, item)) report.prefsUpdated++;
      } else if (await updateHouseholdItem(tx, row, item)) {
        report.prefsUpdated++;
      }
      continue;
    }
    // Yeni hane kalemi
    const existing = householdBySlug.get(item.slug);
    if (existing) {
      resolved.set(item.key, existing);
      if (await updateHouseholdItem(tx, existing, item)) report.prefsUpdated++;
      say("Liste", item.rows[0] ?? null, "info", `"${existing.name}" hanede zaten vardı; yeni kalem açılmadı, bilgileri güncellendi.`);
      continue;
    }
    const values = {
      id: randomUUID(),
      householdId,
      slug: item.slug,
      name: item.name.slice(0, 200),
      category: item.category,
      unit: item.unit,
      defaultPriority: item.defaultPriority,
      preferredSource: item.preferredSource,
      dateTypeDefault: item.dateTypeDefault,
      checkKind: item.checkIntervalDays != null ? (item.checkKind ?? "kit_review") : null,
      checkIntervalDays: item.checkIntervalDays,
      storageHint: item.storageHint,
      note: item.note,
      sort: maxSort + 1000 + newIndex++,
    };
    const inserted = await tx
      .insert(catalogItem)
      .values(values)
      .onConflictDoNothing({ target: [catalogItem.householdId, catalogItem.slug] })
      .returning();
    let row: CatalogItem | undefined = inserted[0];
    if (!row) {
      [row] = await tx
        .select()
        .from(catalogItem)
        .where(and(eq(catalogItem.householdId, householdId), eq(catalogItem.slug, item.slug)));
    } else {
      report.itemsCreated++;
    }
    if (row) {
      resolved.set(item.key, row);
      householdBySlug.set(row.slug, row);
    }
  }

  /* ---- Satır sonuçları ---- */
  for (const row of importPlan.rows) {
    const ref = row.itemKey ? resolved.get(row.itemKey) : undefined;
    if (row.action === "skip" || !ref) {
      report.skipped++;
      say("Liste", row.rowNumber, "info", `Atlandı${row.name ? ` ("${row.name}")` : ""}: ${row.reason ?? "kalem çözülemedi"}.`);
      continue;
    }
    if (row.action === "create") {
      report.added++;
      say("Liste", row.rowNumber, "info", `"${row.name}" yeni kalem: ${ref.name} (${ref.category}).`);
    } else {
      report.matched++;
      const pct = row.match ? ` %${Math.round(row.match.score * 100)}` : "";
      say("Liste", row.rowNumber, "info", `"${row.name}" → ${ref.name}${row.match?.manual ? " (elle seçildi)" : ` (eşleşti${pct})`}.`);
    }
    for (const w of row.warnings) say("Liste", row.rowNumber, "warning", w);
  }
  for (const item of importPlan.items) for (const w of item.warnings) say("Liste", item.rows[0] ?? null, "warning", `${item.name}: ${w}`);

  /* ---- Hedef üstüne yazımları ---- */
  const existingTargets = new Map(
    (await tx.select().from(target).where(eq(target.planId, ctx.planId))).map((t) => [t.catalogItemId, t] as const),
  );
  for (const item of importPlan.items) {
    const ref = resolved.get(item.key);
    const t = item.target;
    if (!ref || !t) continue;
    if (!Number.isFinite(t.quantity) || t.quantity < 0) {
      say("Liste", item.rows[0] ?? null, "warning", `${item.name}: geçersiz hedef miktarı atlandı.`);
      continue;
    }
    const ex = existingTargets.get(ref.id);
    if (ex && ex.unit !== t.unit) {
      say("Liste", item.rows[0] ?? null, "warning", `${ref.name}: plandaki hedef birimi ${ex.unit}, tablodaki ${t.unit}; hedef üstüne yazılmadı.`);
      continue;
    }
    await tx
      .insert(target)
      .values({
        planId: ctx.planId,
        catalogItemId: ref.id,
        quantity: t.quantity,
        unit: t.unit,
        priority: item.priority ?? ref.defaultPriority,
        reason: IMPORT_TARGET_REASON,
        isOverride: true,
        overrideQuantity: t.quantity,
        overrideNote: t.note,
      })
      .onConflictDoUpdate({
        target: [target.planId, target.catalogItemId],
        set: { isOverride: true, overrideQuantity: t.quantity, overrideNote: t.note },
      });
    report.targetsSet++;
  }

  /* ---- Lotlar ve kontrol görevleri ---- */
  const stocked = new Set(
    (
      await tx
        .select({ catalogItemId: lot.catalogItemId })
        .from(lot)
        .where(and(eq(lot.householdId, householdId), inArray(lot.status, [...ACTIVE_LOT_STATUSES])))
    ).map((l) => l.catalogItemId),
  );
  const lotValues: (typeof lot.$inferInsert)[] = [];
  const checkValues: (typeof checkTable.$inferInsert)[] = [];
  for (const row of importPlan.rows) {
    const p = row.lot;
    const ref = row.itemKey ? resolved.get(row.itemKey) : undefined;
    if (!p || row.action === "skip" || !ref) continue;
    if (stocked.has(ref.id)) {
      report.lotsSkipped++;
      say("Liste", row.rowNumber, "info", `${ref.name} için zaten stok kaydı var; yeni lot açılmadı.`);
      continue;
    }
    const valid =
      Number.isFinite(p.quantity) &&
      p.quantity >= 0 &&
      Boolean(p.unit) &&
      DATE_TYPES.has(p.dateType) &&
      (p.expiresOn === null || isValidIso(p.expiresOn)) &&
      (p.precision === null || PRECISIONS.has(p.precision));
    if (!valid) {
      say("Liste", row.rowNumber, "warning", "Lot bilgisi geçersiz; lot oluşturulmadı.");
      continue;
    }
    const id = randomUUID();
    lotValues.push({
      id,
      householdId,
      catalogItemId: ref.id,
      locationId,
      quantity: p.quantity,
      unit: p.unit,
      dateType: p.dateType,
      expiresOn: p.expiresOn,
      datePrecision: p.expiresOn ? p.precision : null,
      status: "active",
      needsCheck: p.needsCheck,
      note: p.note,
      createdBy: userId,
      updatedBy: userId,
    });
    const dateText = p.expiresOn ? ` · ${p.dateType} ${p.expiresOn}` : "";
    say("Liste", row.rowNumber, "info", `Lot: ${formatQuantityText(p.quantity, p.unit)}${dateText}${p.needsCheck ? " (miktarı kontrol edin)" : ""}.`);
    if (row.checkIntervalDays != null && row.checkIntervalDays > 0) {
      checkValues.push({
        householdId,
        lotId: id,
        catalogItemId: ref.id,
        kind: ref.checkKind ?? "kit_review",
        intervalDays: row.checkIntervalDays,
        nextDueOn: addDays(today, row.checkIntervalDays),
      });
    }
  }
  for (const part of chunks(lotValues)) await tx.insert(lot).values(part);
  for (const part of chunks(checkValues)) await tx.insert(checkTable).values(part);
  report.lotsCreated = lotValues.length;
  report.checksCreated = checkValues.length;

  /* ---- "Lotlar" sayfası (geri yükleme) ---- */
  await applySheetLots(
    tx,
    { householdId, userId, today, resolved, globalBySlug, householdBySlug, report, say },
    importPlan,
  );

  /* ---- Siparişler ---- */
  if (importPlan.orders.length) {
    const existingOrders = await tx
      .select({ id: orders.id, site: orders.site, orderNo: orders.orderNo, orderedOn: orders.orderedOn, status: orders.status })
      .from(orders)
      .where(eq(orders.householdId, householdId));
    const titlesByOrder = new Map<string, string[]>();
    if (existingOrders.length) {
      for (const part of chunks(existingOrders.map((o) => o.id))) {
        const lines = await tx.select({ orderId: orderLine.orderId, title: orderLine.title }).from(orderLine).where(inArray(orderLine.orderId, part));
        for (const l of lines) titlesByOrder.set(l.orderId, [...(titlesByOrder.get(l.orderId) ?? []), l.title]);
      }
    }
    const signatures = new Set(existingOrders.map((o) => orderSignature(o, titlesByOrder.get(o.id) ?? [])));
    const slugToId = (slug: string | null, itemKey: string | null): string | null => {
      if (itemKey && resolved.has(itemKey)) return resolved.get(itemKey)!.id;
      if (!slug) return null;
      return (householdBySlug.get(slug) ?? globalBySlug.get(slug))?.id ?? null;
    };
    for (const order of importPlan.orders) {
      const sig = orderSignature(order, order.lines.map((l) => l.title));
      const firstRow = order.lines[0]?.rowNumber ?? null;
      if (signatures.has(sig)) {
        report.ordersSkipped++;
        say("Siparişler", firstRow, "info", `${orderLabel(order)} zaten kayıtlı; atlandı.`);
        continue;
      }
      signatures.add(sig);
      const orderId = randomUUID();
      await tx.insert(orders).values({
        id: orderId,
        householdId,
        site: order.site ?? "",
        orderNo: order.orderNo,
        orderedOn: order.orderedOn && isValidIso(order.orderedOn) ? order.orderedOn : null,
        status: order.status,
        note: order.note,
      });
      const lineValues = order.lines.map((l) => ({
        orderId,
        title: l.title.slice(0, 500),
        quantity: Number.isFinite(l.quantity) && l.quantity > 0 ? l.quantity : 1,
        amount: l.amount != null && Number.isFinite(l.amount) ? round2(l.amount) : null,
        eta: l.eta && isValidIso(l.eta) ? l.eta : null,
        receivedOn: l.receivedOn && isValidIso(l.receivedOn) ? l.receivedOn : null,
        catalogItemId: slugToId(l.catalogSlug, l.itemKey),
      }));
      for (const part of chunks(lineValues)) await tx.insert(orderLine).values(part);
      report.ordersCreated++;
      report.linesCreated += lineValues.length;
      report.ordersTotal += lineValues.reduce((s, l) => s + (l.amount ?? 0), 0);
      say("Siparişler", firstRow, "info", `${orderLabel(order)}: ${lineValues.length} satır, ${formatQuantityText(round2(order.total), "TL")}.`);
      for (const l of order.lines) for (const w of l.warnings) say("Siparişler", l.rowNumber, "warning", w);
    }
    report.ordersTotal = round2(report.ordersTotal);
  }

  for (const w of importPlan.warnings) say(null, null, "warning", w);

  await tx.insert(auditLog).values({
    householdId,
    userId,
    entity: "import",
    entityId: randomUUID(),
    action: "import",
    change: {
      added: report.added,
      matched: report.matched,
      skipped: report.skipped,
      itemsCreated: report.itemsCreated,
      lotsCreated: report.lotsCreated,
      lotsSkipped: report.lotsSkipped,
      locationsCreated: report.locationsCreated,
      productsCreated: report.productsCreated,
      checksCreated: report.checksCreated,
      ordersCreated: report.ordersCreated,
      linesCreated: report.linesCreated,
      ordersTotal: report.ordersTotal,
    },
  });

  return report;
}

function orderLabel(order: PlannedOrder): string {
  const site = order.site || "Sipariş";
  if (order.orderNo) return `${site} ${order.orderNo}`;
  return order.orderedOn ? `${site} (${order.orderedOn})` : site;
}

/**
 * Genel katalog kalemi için hane tercihi: tablodaki değer katalog varsayılanıyla aynıysa
 * tercih temizlenir (null), farklıysa yazılır; tabloda olmayan alanlara dokunulmaz.
 */
async function upsertPref(tx: Db, householdId: string, row: CatalogItem, item: PlannedItem): Promise<boolean> {
  const set: Partial<typeof catalogPref.$inferInsert> = {};
  if (item.preferredSource != null) set.preferredSource = item.preferredSource === row.preferredSource ? null : item.preferredSource;
  if (item.priority != null) set.priority = item.priority === row.defaultPriority ? null : item.priority;
  if (item.storageHint != null) set.storageHint = sameStorageHint(item.storageHint, row.storageHint) ? null : item.storageHint;
  if (item.note != null) set.note = item.note === row.note ? null : item.note;
  if (item.checkIntervalDays != null) {
    set.checkIntervalDays = item.checkIntervalDays === row.checkIntervalDays ? null : item.checkIntervalDays;
  }
  if (!Object.keys(set).length) return false;
  const hasValue = Object.values(set).some((v) => v != null);
  if (!hasValue) {
    // Yalnızca temizleme: tercih satırı yoksa yazmaya gerek yok
    const [existing] = await tx
      .select({ id: catalogPref.catalogItemId })
      .from(catalogPref)
      .where(and(eq(catalogPref.householdId, householdId), eq(catalogPref.catalogItemId, row.id)));
    if (!existing) return false;
  }
  await tx
    .insert(catalogPref)
    .values({ householdId, catalogItemId: row.id, ...set })
    .onConflictDoUpdate({ target: [catalogPref.householdId, catalogPref.catalogItemId], set: { ...set, updatedAt: new Date() } });
  return true;
}

/** Hane kalemi: tercihler doğrudan kalemin alanlarına yazılır. */
async function updateHouseholdItem(tx: Db, row: CatalogItem, item: PlannedItem): Promise<boolean> {
  const set: Partial<typeof catalogItem.$inferInsert> = {};
  if (item.preferredSource != null && item.preferredSource !== row.preferredSource) set.preferredSource = item.preferredSource;
  if (item.priority != null && item.priority !== row.defaultPriority) set.defaultPriority = item.priority;
  if (item.storageHint != null && !sameStorageHint(item.storageHint, row.storageHint)) set.storageHint = item.storageHint;
  if (item.note != null && item.note !== row.note) set.note = item.note;
  if (item.checkIntervalDays != null && item.checkIntervalDays !== row.checkIntervalDays) {
    set.checkIntervalDays = item.checkIntervalDays;
    if (!row.checkKind) set.checkKind = "kit_review";
  }
  if (!Object.keys(set).length) return false;
  await tx.update(catalogItem).set(set).where(eq(catalogItem.id, row.id));
  return true;
}
