/**
 * "Lotlar" sayfasını yazar (SPEC §5.11 geri yükleme). `applyImport` işleminin (transaction) içinde çalışır.
 *
 * - Konum adı hanede varsa o konum, yoksa yeni konum açılır; konum boşsa lot konumsuz kalır (dışa aktarılan
 *   konumsuz lot aynen geri gelsin diye varsayılan konum kullanılmaz).
 * - Ürün (marka + ad) aynı kalemin hane ya da genel ürünlerinde aynı adla varsa o ürün, yoksa
 *   "import" kaynaklı hane ürünü oluşturulur.
 * - Yeniden içe aktarmada çoğaltma yok: aynı kalem, birim, miktar, tarih türü, tarih ve (sayfada
 *   yazılıysa) konumdaki kayıtlı lot eşleşir ve yeni lot açılmaz. Her kayıtlı lot en çok bir satırla
 *   eşleşir; aynı durumdaki lot önce seçilir.
 * - Stoktaki lotlara (stokta/açıldı/çantada) kalemin kontrol görevi kurulur (hane tercihi önce).
 */
import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNull, or } from "drizzle-orm";
import { addDays, formatLotDate, isValidIso } from "@/lib/dates";
import type { Db } from "@/lib/db/client";
import { type CatalogItem, catalogItem, catalogPref, check as checkTable, location, lot, product } from "@/lib/db/schema";
import { lotStatusLabel } from "@/lib/i18n/tr";
import { newQrToken } from "@/lib/services/household";
import { formatQuantityText } from "./parseQuantity";
import { IN_STOCK_STATUSES, nameKey } from "./plan-lots";
import type { ImportMessage, ImportPlan, ImportReport } from "./types";

const DATE_TYPES = new Set(["STT", "TETT", "SKT", "check", "none"]);
const PRECISIONS = new Set(["day", "month", "year"]);
const STATUSES = new Set(["active", "opened", "consumed", "discarded", "donated", "in_bag"]);

export interface ApplySheetLotsContext {
  householdId: string;
  userId: string;
  today: string;
  /** Plan anahtarı → yazılmış katalog kalemi */
  resolved: Map<string, CatalogItem>;
  globalBySlug: Map<string, CatalogItem>;
  householdBySlug: Map<string, CatalogItem>;
  report: ImportReport;
  say: (sheet: ImportMessage["sheet"], rowNumber: number | null, level: ImportMessage["level"], text: string) => void;
}

export async function applySheetLots(tx: Db, ctx: ApplySheetLotsContext, importPlan: ImportPlan): Promise<void> {
  const planned = (importPlan.lots ?? []).filter((l) => l.action === "create");
  const { householdId, userId, today, report, say } = ctx;
  for (const l of importPlan.lots ?? []) {
    if (l.action === "skip") say("Lotlar", l.rowNumber, "warning", `Atlandı${l.itemName ? ` ("${l.itemName}")` : ""}: ${l.reason ?? "kalem çözülemedi"}.`);
  }
  if (!planned.length) return;

  /* ---- Kalemler ---- */
  const refs = planned.map((l) => {
    if (l.itemKey && ctx.resolved.has(l.itemKey)) return ctx.resolved.get(l.itemKey)!;
    if (!l.catalogSlug) return undefined;
    return (l.scope === "household" ? ctx.householdBySlug : ctx.globalBySlug).get(l.catalogSlug);
  });
  const itemIds = [...new Set(refs.filter((r): r is CatalogItem => Boolean(r)).map((r) => r.id))];
  if (!itemIds.length) {
    for (const l of planned) say("Lotlar", l.rowNumber, "warning", `"${l.itemName}" kalemi bulunamadı; lot eklenmedi.`);
    return;
  }
  // Güncel kalem satırları (içe aktarma kontrol sıklığını değiştirmiş olabilir) ve hane tercihleri
  const items = new Map((await tx.select().from(catalogItem).where(inArray(catalogItem.id, itemIds))).map((i) => [i.id, i] as const));
  const prefs = new Map(
    (
      await tx
        .select({ id: catalogPref.catalogItemId, days: catalogPref.checkIntervalDays })
        .from(catalogPref)
        .where(and(eq(catalogPref.householdId, householdId), inArray(catalogPref.catalogItemId, itemIds)))
    ).map((p) => [p.id, p.days] as const),
  );

  /* ---- Kayıtlı lotlar, konumlar, ürünler ---- */
  const locations = await tx.select({ id: location.id, name: location.name }).from(location).where(eq(location.householdId, householdId));
  const locationByName = new Map<string, string>();
  for (const loc of locations) if (!locationByName.has(nameKey(loc.name))) locationByName.set(nameKey(loc.name), loc.id);
  const locationName = new Map(locations.map((loc) => [loc.id, nameKey(loc.name)] as const));

  const existing = await tx
    .select({
      id: lot.id,
      catalogItemId: lot.catalogItemId,
      locationId: lot.locationId,
      quantity: lot.quantity,
      unit: lot.unit,
      dateType: lot.dateType,
      expiresOn: lot.expiresOn,
      status: lot.status,
    })
    .from(lot)
    .where(and(eq(lot.householdId, householdId), inArray(lot.catalogItemId, itemIds)));
  const pool = new Map<string, typeof existing>();
  for (const e of existing) pool.set(e.catalogItemId, [...(pool.get(e.catalogItemId) ?? []), e]);
  const used = new Set<string>();

  const products = await tx
    .select({ id: product.id, catalogItemId: product.catalogItemId, brand: product.brand, name: product.name })
    .from(product)
    .where(and(inArray(product.catalogItemId, itemIds), or(isNull(product.householdId), eq(product.householdId, householdId))));
  const productByName = new Map<string, string>();
  for (const p of products) {
    const full = nameKey([p.brand, p.name].filter(Boolean).join(" "));
    const k = `${p.catalogItemId}|${full}`;
    if (!productByName.has(k)) productByName.set(k, p.id);
    const plain = `${p.catalogItemId}|${nameKey(p.name)}`;
    if (!productByName.has(plain)) productByName.set(plain, p.id);
  }

  let locationSort = locations.length;
  const lotValues: (typeof lot.$inferInsert)[] = [];
  const checkValues: (typeof checkTable.$inferInsert)[] = [];

  for (let i = 0; i < planned.length; i++) {
    const p = planned[i];
    const ref = refs[i] ? items.get(refs[i]!.id) : undefined;
    for (const w of p.warnings) say("Lotlar", p.rowNumber, "warning", w);
    if (!ref) {
      say("Lotlar", p.rowNumber, "warning", `"${p.itemName}" kalemi bulunamadı; lot eklenmedi.`);
      continue;
    }
    const valid =
      Number.isFinite(p.quantity) &&
      p.quantity >= 0 &&
      Boolean(p.unit) &&
      p.unit.length <= 20 &&
      DATE_TYPES.has(p.dateType) &&
      STATUSES.has(p.status) &&
      (p.expiresOn === null || isValidIso(p.expiresOn)) &&
      (p.precision === null || PRECISIONS.has(p.precision));
    if (!valid) {
      say("Lotlar", p.rowNumber, "warning", "Lot bilgisi geçersiz; lot oluşturulmadı.");
      continue;
    }
    const wantLocation = p.location ? nameKey(p.location) : null;
    const label = `${ref.name}: ${formatQuantityText(p.quantity, p.unit)}${p.expiresOn ? ` · ${p.dateType} ${formatLotDate(p.expiresOn, p.precision)}` : ""}`;

    /* ---- Çoğaltma kontrolü ---- */
    const candidates = (pool.get(ref.id) ?? []).filter(
      (e) =>
        !used.has(e.id) &&
        e.unit === p.unit &&
        Math.abs(e.quantity - p.quantity) < 1e-9 &&
        e.dateType === p.dateType &&
        (e.expiresOn ?? null) === p.expiresOn &&
        (wantLocation === null || (e.locationId != null && locationName.get(e.locationId) === wantLocation)),
    );
    const match = candidates.find((e) => e.status === p.status) ?? candidates[0];
    if (match) {
      used.add(match.id);
      report.lotsSkipped++;
      say("Lotlar", p.rowNumber, "info", `${label} zaten kayıtlı; yeni lot açılmadı.`);
      continue;
    }

    /* ---- Konum ---- */
    let locationId: string | null = null;
    if (p.location && wantLocation) {
      locationId = locationByName.get(wantLocation) ?? null;
      if (!locationId) {
        locationId = randomUUID();
        await tx.insert(location).values({ id: locationId, householdId, name: p.location, qrToken: newQrToken(), sort: locationSort++ });
        locationByName.set(wantLocation, locationId);
        locationName.set(locationId, wantLocation);
        report.locationsCreated++;
        say("Lotlar", p.rowNumber, "info", `Yeni konum: ${p.location} (Ayarlar → Konumlar'dan sıcaklık bilgilerini girin).`);
      }
    }

    /* ---- Ürün ---- */
    let productId: string | null = null;
    if (p.product) {
      const k = `${ref.id}|${nameKey(p.product)}`;
      productId = productByName.get(k) ?? null;
      if (!productId) {
        productId = randomUUID();
        await tx.insert(product).values({ id: productId, catalogItemId: ref.id, householdId, name: p.product.slice(0, 200), source: "import" });
        productByName.set(k, productId);
        report.productsCreated++;
      }
    }

    const id = randomUUID();
    lotValues.push({
      id,
      householdId,
      catalogItemId: ref.id,
      productId,
      locationId,
      quantity: p.quantity,
      unit: p.unit,
      dateType: p.dateType,
      expiresOn: p.expiresOn,
      datePrecision: p.expiresOn ? p.precision : null,
      status: p.status,
      needsCheck: p.needsCheck,
      note: p.note?.slice(0, 2000) ?? null,
      createdBy: userId,
      updatedBy: userId,
    });
    say("Lotlar", p.rowNumber, "info", `Lot: ${label}${p.status !== "active" ? ` (${lotStatusLabel[p.status]})` : ""}.`);

    const interval = prefs.get(ref.id) ?? ref.checkIntervalDays;
    if (ref.checkKind && interval && interval > 0 && IN_STOCK_STATUSES.includes(p.status)) {
      checkValues.push({
        householdId,
        lotId: id,
        catalogItemId: ref.id,
        locationId,
        kind: ref.checkKind,
        intervalDays: interval,
        nextDueOn: addDays(today, interval),
      });
    }
  }
  for (let i = 0; i < lotValues.length; i += 200) await tx.insert(lot).values(lotValues.slice(i, i + 200));
  for (let i = 0; i < checkValues.length; i += 200) await tx.insert(checkTable).values(checkValues.slice(i, i + 200));
  report.lotsCreated += lotValues.length;
  report.checksCreated += checkValues.length;
}
