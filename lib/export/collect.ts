/**
 * Dışa aktarma verisini veritabanından toplar (SPEC §5.11). Yazma işlemi yapmaz.
 *
 * Liste: hanenin takip ettiği kalemler = plandaki hedefler ∪ aktif lotu olanlar ∪ hane tercihi olanlar
 * ∪ hanenin kendi kalemleri. Değerler hane tercihi (catalog_pref) → hedef → katalog sırasıyla seçilir.
 */
import { and, asc, desc, eq, inArray, isNull, or } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { catalogItem, catalogPref, household, location, lot, orderLine, orders, plan, product, target } from "@/lib/db/schema";
import type { DatePrecision } from "@/lib/engine/types";
import { IMPORT_CATEGORIES } from "@/lib/import/mapping";
import type { ExportData, ExportListItem, ExportLot, ExportOrder } from "./types";

const IN_STOCK = new Set(["active", "opened", "in_bag"]);

function categoryRank(category: string): number {
  const i = (IMPORT_CATEGORIES as readonly string[]).indexOf(category);
  return i === -1 ? IMPORT_CATEGORIES.length : i;
}

/**
 * @param planId Hedeflerin alınacağı plan; verilmezse hanenin ilk etkin ev planı (çanta planı değil).
 */
export async function collectExportData(db: Db, householdId: string, today: string, planId?: string | null): Promise<ExportData> {
  const [hh] = await db.select({ name: household.name }).from(household).where(eq(household.id, householdId));
  if (!hh) throw new Error("Hane bulunamadı.");

  const [planRow] = planId
    ? await db
        .select()
        .from(plan)
        .where(and(eq(plan.id, planId), eq(plan.householdId, householdId)))
    : await db
        .select()
        .from(plan)
        .where(eq(plan.householdId, householdId))
        .orderBy(desc(plan.active), asc(plan.evacuation), asc(plan.sort), asc(plan.createdAt))
        .limit(1);
  if (planId && !planRow) throw new Error("Plan bulunamadı ya da bu haneye ait değil.");

  const [items, prefs, targets, lotRows, orderRows] = await Promise.all([
    db
      .select()
      .from(catalogItem)
      .where(or(isNull(catalogItem.householdId), eq(catalogItem.householdId, householdId))),
    db.select().from(catalogPref).where(eq(catalogPref.householdId, householdId)),
    planRow ? db.select().from(target).where(eq(target.planId, planRow.id)) : Promise.resolve([]),
    db
      .select({
        lot,
        locationName: location.name,
        productName: product.name,
        productBrand: product.brand,
      })
      .from(lot)
      .leftJoin(location, eq(lot.locationId, location.id))
      .leftJoin(product, eq(lot.productId, product.id))
      .where(eq(lot.householdId, householdId)),
    db
      .select()
      .from(orders)
      .where(eq(orders.householdId, householdId))
      .orderBy(asc(orders.orderedOn), asc(orders.createdAt)),
  ]);

  const itemById = new Map(items.map((i) => [i.id, i] as const));
  const prefById = new Map(prefs.map((p) => [p.catalogItemId, p] as const));
  const targetById = new Map(targets.map((t) => [t.catalogItemId, t] as const));

  // Aktif lotlar: "Tamam" ve en yakın tarih
  const stock = new Map<string, { inStock: boolean; earliest: { iso: string; precision: DatePrecision | null } | null }>();
  for (const { lot: l } of lotRows) {
    if (!IN_STOCK.has(l.status)) continue;
    const s = stock.get(l.catalogItemId) ?? { inStock: true, earliest: null };
    if (l.expiresOn && (!s.earliest || l.expiresOn < s.earliest.iso)) s.earliest = { iso: l.expiresOn, precision: l.datePrecision };
    stock.set(l.catalogItemId, s);
  }

  const tracked = new Set<string>([...targetById.keys(), ...stock.keys(), ...prefById.keys()]);
  for (const i of items) if (i.householdId === householdId) tracked.add(i.id);

  const listItems: { value: ExportListItem; sort: number }[] = [];
  for (const id of tracked) {
    const item = itemById.get(id);
    if (!item) continue;
    const pref = prefById.get(id);
    const t = targetById.get(id);
    const s = stock.get(id);
    const quantity = t ? (t.isOverride && t.overrideQuantity != null ? t.overrideQuantity : t.quantity) : null;
    listItems.push({
      sort: item.sort,
      value: {
        slug: item.slug,
        name: item.name,
        category: item.category,
        unit: item.unit,
        target: t && quantity != null ? { quantity, unit: t.unit, isOverride: t.isOverride } : null,
        source: pref?.preferredSource ?? item.preferredSource ?? null,
        storageHint: pref?.storageHint ?? item.storageHint ?? null,
        priority: pref?.priority ?? t?.priority ?? item.defaultPriority,
        inStock: Boolean(s?.inStock),
        earliestExpiry: s?.earliest ?? null,
        checkIntervalDays: pref?.checkIntervalDays ?? item.checkIntervalDays ?? null,
        note: pref?.note ?? item.note ?? null,
      },
    });
  }
  listItems.sort(
    (a, b) =>
      categoryRank(a.value.category) - categoryRank(b.value.category) ||
      a.value.category.localeCompare(b.value.category, "tr") ||
      a.sort - b.sort ||
      a.value.name.localeCompare(b.value.name, "tr"),
  );

  const lots: { value: ExportLot; rank: number; sort: number }[] = lotRows.map(({ lot: l, locationName, productName, productBrand }) => {
    const item = itemById.get(l.catalogItemId);
    return {
      rank: categoryRank(item?.category ?? ""),
      sort: item?.sort ?? 0,
      value: {
        itemName: item?.name ?? "",
        category: item?.category ?? "",
        productName: productName ? [productBrand, productName].filter(Boolean).join(" ") : null,
        quantity: l.quantity,
        unit: l.unit,
        dateType: l.dateType,
        expiresOn: l.expiresOn,
        precision: l.datePrecision,
        location: locationName ?? null,
        status: l.status,
        note: l.note,
      },
    };
  });
  lots.sort(
    (a, b) =>
      a.rank - b.rank ||
      a.sort - b.sort ||
      a.value.itemName.localeCompare(b.value.itemName, "tr") ||
      (a.value.expiresOn ?? "9999").localeCompare(b.value.expiresOn ?? "9999"),
  );

  const orderIds = orderRows.map((o) => o.id);
  const lineRows = orderIds.length
    ? await db.select().from(orderLine).where(inArray(orderLine.orderId, orderIds)).orderBy(asc(orderLine.createdAt))
    : [];
  const linesByOrder = new Map<string, typeof lineRows>();
  for (const l of lineRows) linesByOrder.set(l.orderId, [...(linesByOrder.get(l.orderId) ?? []), l]);
  const exportOrders: ExportOrder[] = orderRows.map((o) => ({
    site: o.site,
    orderNo: o.orderNo,
    orderedOn: o.orderedOn,
    status: o.status,
    note: o.note,
    lines: (linesByOrder.get(o.id) ?? []).map((l) => ({
      title: l.title,
      quantity: l.quantity,
      amount: l.amount,
      eta: l.eta,
      receivedOn: l.receivedOn,
      itemName: l.catalogItemId ? (itemById.get(l.catalogItemId)?.name ?? null) : null,
    })),
  }));

  return {
    householdName: hh.name,
    planName: planRow?.name ?? null,
    planDays: planRow?.days ?? null,
    today,
    items: listItems.map((x) => x.value),
    lots: lots.map((x) => x.value),
    orders: exportOrders,
  };
}
