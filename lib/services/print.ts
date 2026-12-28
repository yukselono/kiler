/**
 * Kağıt yedek belgelerinin verisi (envanter, acil çanta, aile kartı). Next.js'e bağlı değildir.
 */
import { and, asc, eq, inArray } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { catalogItem, location, lot, product } from "@/lib/db/schema";
import { computeStock, computeTargets, coverFoodGaps } from "@/lib/engine";
import type { PlanInput } from "@/lib/engine/types";
import { formatLotDate } from "@/lib/dates";
import { formatNumber } from "@/lib/i18n/tr";
import { effectiveExpiry } from "@/lib/inventory/status";
import { productTitle } from "@/lib/inventory/title";
import type { PrintBagItem, PrintInventoryLocation } from "@/lib/print/documents";
import { buildEngineInput, type HouseholdModel, loadHouseholdModel, toCatalogItemInput } from "./model";
import { getPlanStock, loadStockLots } from "./targets";

const collator = new Intl.Collator("tr-TR", { sensitivity: "base", numeric: true });

const STATUS_NOTE: Partial<Record<string, string>> = { opened: "açıldı", in_bag: "acil çantada" };

/** Konum konum etkin lotlar; konumsuzlar en sonda. */
export async function loadInventoryPrint(db: Db, householdId: string): Promise<PrintInventoryLocation[]> {
  const [locations, rows] = await Promise.all([
    db
      .select({ id: location.id, name: location.name })
      .from(location)
      .where(eq(location.householdId, householdId))
      .orderBy(asc(location.sort), asc(location.name)),
    db
      .select({ lot, itemName: catalogItem.name, brand: product.brand, productName: product.name })
      .from(lot)
      .innerJoin(catalogItem, eq(catalogItem.id, lot.catalogItemId))
      .leftJoin(product, eq(product.id, lot.productId))
      .where(and(eq(lot.householdId, householdId), inArray(lot.status, ["active", "opened", "in_bag"]))),
  ]);
  const byLoc = new Map<string | null, PrintInventoryLocation["rows"]>();
  const sortKey = new Map<object, string>();
  for (const r of rows) {
    const exp = effectiveExpiry(r.lot);
    const fromOpening = exp != null && exp !== r.lot.expiresOn;
    const title = r.productName ? productTitle({ brand: r.brand, name: r.productName }) : r.itemName;
    const notes = [STATUS_NOTE[r.lot.status], fromOpening ? "açıldıktan sonraki süre" : null, r.lot.note].filter(Boolean).join(" · ") || null;
    const row = {
      title,
      quantity: r.lot.quantity,
      unit: r.lot.unit,
      expiry: exp ? (fromOpening ? formatLotDate(exp) : formatLotDate(exp, r.lot.datePrecision)) : null,
      dateType: exp && !fromOpening && r.lot.dateType !== "none" && r.lot.dateType !== "check" ? r.lot.dateType : null,
      notes,
    };
    sortKey.set(row, exp ?? "9999-12-31");
    const key = r.lot.locationId;
    byLoc.set(key, [...(byLoc.get(key) ?? []), row]);
  }
  const sortRows = (list: PrintInventoryLocation["rows"]) =>
    list.sort((a, b) => collator.compare(a.title, b.title) || (sortKey.get(a) ?? "").localeCompare(sortKey.get(b) ?? ""));
  const out: PrintInventoryLocation[] = locations.map((l) => ({ name: l.name, rows: sortRows(byLoc.get(l.id) ?? []) }));
  const known = new Set(locations.map((l) => l.id));
  const orphan = [...byLoc.entries()].filter(([k]) => k === null || !known.has(k)).flatMap(([, v]) => v);
  if (orphan.length) out.push({ name: "Konumu belirtilmemiş", rows: sortRows(orphan) });
  return out;
}

/** Planı olmayan hane için 72 saatlik varsayılan acil çanta (evden çıkış senaryosu). */
const FALLBACK_BAG: PlanInput = { name: "72 saatlik acil çanta", days: 3, outages: ["power", "water", "gas", "comms"], evacuation: true, seasonMode: "auto", campStove: false };

function amountText(quantity: number, unit: string, pack?: { size: number; unit: string; count: number } | null): string {
  const base = `${formatNumber(quantity, unit === "kcal" ? 0 : 2)} ${unit}`;
  if (pack && pack.count > 0 && unit === "kcal") return `${base} (≈ ${pack.count} paket)`;
  if (pack && pack.count > 0 && pack.unit !== unit) return `${base} (${pack.count} × ${formatNumber(pack.size, 2)} ${pack.unit})`;
  return base;
}

export async function loadGoBagPrint(
  db: Db,
  model: HouseholdModel,
  today: string,
): Promise<{ planName: string; days: number; computed: boolean; items: PrintBagItem[] }> {
  const evac = model.plans.find((p) => p.active && p.evacuation) ?? model.plans.find((p) => p.evacuation) ?? null;
  let lines: { slug: string; target: { quantity: number; unit: string; priority: string; pack?: { size: number; unit: string; count: number } | null; note?: string }; current: number; covered?: number; gap: number }[];
  let planName: string;
  let days: number;
  if (evac) {
    const stock = await getPlanStock(db, model, evac, today);
    lines = stock.lines;
    planName = evac.name;
    days = evac.days;
  } else {
    const input = buildEngineInput(model, FALLBACK_BAG, today);
    const result = computeTargets(input);
    const base = {
      lots: await loadStockLots(db, model),
      today,
      days: FALLBACK_BAG.days,
      evacuation: true,
      params: model.params,
      catalog: model.catalog.map(toCatalogItemInput),
    };
    lines = coverFoodGaps(computeStock({ ...base, targets: result.targets }), { ...base, cooking: false });
    planName = FALLBACK_BAG.name ?? "Acil çanta";
    days = FALLBACK_BAG.days;
  }
  const PRIORITY_ORDER: Record<string, number> = { kritik: 0, onemli: 1, iyi: 2 };
  const items: PrintBagItem[] = lines
    .filter((l) => l.target.quantity > 0)
    .map((l) => {
      const entry = model.bySlug.get(l.slug);
      return {
        name: entry?.item.name ?? l.slug,
        category: entry?.item.category ?? "Diğer",
        target: amountText(l.target.quantity, l.target.unit, l.target.pack),
        inBag: `${formatNumber(l.current + (l.covered ?? 0), l.target.unit === "kcal" ? 0 : 2)} ${l.target.unit}`,
        complete: l.gap <= 0,
        priority: l.target.priority,
        note: l.target.note ?? null,
      };
    })
    .sort((a, b) => collator.compare(a.category, b.category) || (PRIORITY_ORDER[a.priority] ?? 9) - (PRIORITY_ORDER[b.priority] ?? 9) || collator.compare(a.name, b.name));
  return { planName, days, computed: !evac, items };
}

export { loadHouseholdModel };
