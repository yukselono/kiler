/**
 * "Lotlar" sayfasının planı (SPEC §5.11): dışa aktarılan dosya geri yüklenince lotlar konum, tarih
 * ve durumlarıyla geri gelir.
 *
 * Kalem çözümü sırası: aynı dosyadaki Liste satırı (tablodaki ad ya da eşleştiği kalemin adı) →
 * katalogda aynı ad (hane kalemi önce) → benzer ad (puan ≥ 0,8). Çözülemeyen satır atlanır ve
 * önizlemede gösterilir. Bir kalemin Lotlar sayfasında lotu varsa Liste satırının kendi lot önerisi
 * (Tamam/SKT sütunlarından) kullanılmaz; böylece aynı stok iki kez eklenmez.
 */
import { endOfMonthIso, isoDate, normalizeTr } from "@/lib/dates";
import type { DatePrecision, DateType, LotStatus } from "@/lib/engine/types";
import { CROSS_CATEGORY_THRESHOLD, cellText, createMatcher, lotDateType, normalizeForMatch, parseDateCellDetailed } from "./mapping";
import { parseCount } from "./parseQuantity";
import type { CatalogEntry, ImportOptions, PlannedItem, PlannedLot, PlannedRow, RawLotRow } from "./types";

export const IN_STOCK_STATUSES: readonly LotStatus[] = ["active", "opened", "in_bag"];

const DATE_TYPE_TEXT: Record<string, DateType> = {
  stt: "STT",
  tett: "TETT",
  skt: "SKT",
  kontrol: "check",
  check: "check",
  "tarih yok": "none",
  yok: "none",
  none: "none",
};

const PRECISION_TEXT: Record<string, DatePrecision> = {
  gun: "day",
  day: "day",
  ay: "month",
  month: "month",
  yil: "year",
  year: "year",
};

const STATUS_TEXT: Record<string, LotStatus> = {
  stokta: "active",
  aktif: "active",
  var: "active",
  active: "active",
  acildi: "opened",
  acik: "opened",
  opened: "opened",
  tuketildi: "consumed",
  bitti: "consumed",
  consumed: "consumed",
  atildi: "discarded",
  discarded: "discarded",
  bagislandi: "donated",
  donated: "donated",
  cantada: "in_bag",
  "acil durum cantasinda": "in_bag",
  in_bag: "in_bag",
};

export function parseLotDateType(raw: string | null): DateType | null {
  return raw ? (DATE_TYPE_TEXT[normalizeForMatch(raw)] ?? null) : null;
}

export function parseLotPrecision(raw: string | null): DatePrecision | null {
  return raw ? (PRECISION_TEXT[normalizeForMatch(raw)] ?? null) : null;
}

export function parseLotStatus(raw: string | null): LotStatus | null {
  return raw ? (STATUS_TEXT[normalizeForMatch(raw).replace(/\s+/g, " ")] ?? STATUS_TEXT[raw.trim()] ?? null) : null;
}

/** Hassasiyet sütunu tarihi düzeltir: "Ay" → ayın son günü, "Yıl" → 31 Aralık. */
function withPrecision(iso: string, precision: DatePrecision): string {
  const y = +iso.slice(0, 4);
  const m = +iso.slice(5, 7);
  if (precision === "year") return isoDate(y, 12, 31);
  if (precision === "month") return endOfMonthIso(y, m);
  return iso;
}

interface ItemRef {
  itemKey: string | null;
  slug: string;
  scope: "global" | "household";
  name: string;
  /** Tarih türü tahmini için */
  category: string;
  dateTypeDefault: string | null;
  unit: string;
  checkKind: string | null;
  checkIntervalDays: number | null;
  skippedRow?: number;
}

export interface PlanSheetLotsInput {
  lotRows: RawLotRow[];
  rows: PlannedRow[];
  items: PlannedItem[];
  catalog: CatalogEntry[];
  options: Required<Pick<ImportOptions, "foodDateType" | "otherDateType">>;
}

/** Lotlar sayfası satırlarını planlar ve kapsanan Liste satırlarının lot önerisini kaldırır. */
export function planSheetLots(input: PlanSheetLotsInput): PlannedLot[] {
  const { lotRows, rows, items, catalog, options } = input;
  if (!lotRows.length) return [];

  const itemByKey = new Map(items.map((i) => [i.key, i] as const));
  const refOfItem = (i: PlannedItem): ItemRef => ({
    itemKey: i.key,
    slug: i.slug,
    scope: i.scope,
    name: i.name,
    category: i.category,
    dateTypeDefault: i.dateTypeDefault,
    unit: i.unit,
    checkKind: i.checkKind,
    checkIntervalDays: i.checkIntervalDays ?? catalog.find((c) => c.slug === i.slug && Boolean(c.householdId) === (i.scope === "household"))?.checkIntervalDays ?? null,
  });

  // 1) Aynı dosyanın Liste satırları: tablodaki ad ve eşleştiği kalemin adı
  const fromList = new Map<string, ItemRef>();
  for (const r of rows) {
    const k = normalizeForMatch(r.name);
    if (!k) continue;
    const item = r.itemKey ? itemByKey.get(r.itemKey) : undefined;
    if (item) {
      const ref = refOfItem(item);
      if (!fromList.has(k)) fromList.set(k, ref);
      const nk = normalizeForMatch(item.name);
      if (!fromList.has(nk)) fromList.set(nk, ref);
    } else if (r.action === "skip" && r.reason === "Önizlemede atlandı" && !fromList.has(k)) {
      fromList.set(k, { itemKey: null, slug: "", scope: "global", name: r.name, category: "", dateTypeDefault: null, unit: "", checkKind: null, checkIntervalDays: null, skippedRow: r.rowNumber });
    }
  }
  // 2) Katalogda aynı ad (hane kalemi genel kalemin önüne geçer)
  const keyFor = (c: CatalogEntry) => `cat:${c.householdId ? "h" : "g"}:${c.slug}`;
  const refOfEntry = (c: CatalogEntry): ItemRef => {
    const planned = itemByKey.get(keyFor(c));
    if (planned) return refOfItem(planned);
    return {
      itemKey: null,
      slug: c.slug,
      scope: c.householdId ? "household" : "global",
      name: c.name,
      category: c.category,
      dateTypeDefault: c.dateTypeDefault ?? null,
      unit: c.unit,
      checkKind: c.checkKind ?? null,
      checkIntervalDays: c.checkIntervalDays ?? null,
    };
  };
  const byName = new Map<string, CatalogEntry>();
  for (const c of catalog) if (!c.householdId) byName.set(normalizeForMatch(c.name), c);
  for (const c of catalog) if (c.householdId) byName.set(normalizeForMatch(c.name), c);
  let matcher: ReturnType<typeof createMatcher<CatalogEntry>> | null = null;

  const out: PlannedLot[] = [];
  for (const raw of lotRows) {
    const warnings: string[] = [];
    const itemName = raw.item?.replace(/\s+/g, " ").trim() ?? "";
    const lot: PlannedLot = {
      rowNumber: raw.rowNumber,
      itemName,
      action: "skip",
      itemKey: null,
      catalogSlug: null,
      scope: null,
      matchedName: null,
      matchedVia: null,
      product: raw.product?.trim() || null,
      quantity: 1,
      unit: raw.unit?.trim() || "",
      dateType: "none",
      expiresOn: null,
      precision: null,
      location: raw.location?.replace(/\s+/g, " ").trim().slice(0, 100) || null,
      status: "active",
      needsCheck: false,
      note: raw.note?.trim() || null,
      warnings,
    };
    out.push(lot);
    if (!itemName) {
      lot.reason = "Kalem adı boş";
      continue;
    }

    /* ---- Kalem ---- */
    const key = normalizeForMatch(itemName);
    let ref: ItemRef | null = fromList.get(key) ?? null;
    let via: PlannedLot["matchedVia"] = ref ? "list" : null;
    if (ref?.skippedRow) {
      lot.reason = `Liste ${ref.skippedRow}. satır önizlemede atlandı`;
      continue;
    }
    if (!ref) {
      const exact = byName.get(key);
      if (exact) {
        ref = refOfEntry(exact);
        via = "catalog";
      }
    }
    if (!ref) {
      matcher ??= createMatcher(catalog);
      const m = matcher.match(itemName, null);
      if (m.match && m.match.score >= CROSS_CATEGORY_THRESHOLD) {
        ref = refOfEntry(m.match.item);
        via = "fuzzy";
        warnings.push(`"${m.match.name}" kalemine eşlendi (%${Math.round(m.match.score * 100)}).`);
      }
    }
    if (!ref) {
      lot.reason = "Kalem katalogda ya da Liste sayfasında bulunamadı";
      continue;
    }
    Object.assign(lot, { itemKey: ref.itemKey, catalogSlug: ref.slug, scope: ref.scope, matchedName: ref.name, matchedVia: via });

    /* ---- Miktar ve birim ---- */
    const qty = typeof raw.quantity === "number" ? raw.quantity : parseCount(cellText(raw.quantity));
    if (qty == null || !Number.isFinite(qty) || qty < 0) {
      lot.needsCheck = true;
      warnings.push(cellText(raw.quantity) ? `Miktar okunamadı: "${cellText(raw.quantity)}"; 1 sayıldı, kontrol edin.` : "Miktar yok; 1 sayıldı, kontrol edin.");
    } else {
      lot.quantity = qty;
    }
    if (!lot.unit) lot.unit = ref.unit;
    if (lot.unit.length > 20) {
      warnings.push(`Birim çok uzun: "${lot.unit.slice(0, 30)}"; kalemin birimi (${ref.unit}) kullanıldı.`);
      lot.unit = ref.unit;
    }

    /* ---- Tarih ---- */
    const parsed = parseDateCellDetailed(raw.date, raw.dateFormat);
    if (parsed.status === "invalid") warnings.push(`Tarih okunamadı: "${cellText(raw.date)}"; tarihsiz eklenecek.`);
    if (parsed.date) {
      const precisionText = parseLotPrecision(raw.precision);
      if (raw.precision && !precisionText) warnings.push(`Hassasiyet anlaşılamadı: "${raw.precision}".`);
      const precision = precisionText ?? parsed.date.precision;
      lot.precision = precision;
      lot.expiresOn = precision === parsed.date.precision ? parsed.date.iso : withPrecision(parsed.date.iso, precision);
    }
    const dt = parseLotDateType(raw.dateType);
    if (raw.dateType && !dt) warnings.push(`Tarih türü anlaşılamadı: "${raw.dateType}".`);
    lot.dateType = dt ?? lotDateType({ category: ref.category, name: ref.name, dateTypeDefault: ref.dateTypeDefault }, Boolean(lot.expiresOn), options);

    /* ---- Durum ---- */
    const status = parseLotStatus(raw.status);
    if (raw.status && !status) warnings.push(`Durum anlaşılamadı: "${raw.status}"; "Stokta" sayıldı.`);
    lot.status = status ?? "active";
    lot.action = "create";
  }

  // Lotlar sayfasında lotu olan kalemlerde Liste satırının lot önerisi kullanılmaz
  const covered = new Map<string, number>();
  for (const l of out) if (l.action === "create" && l.itemKey) covered.set(l.itemKey, (covered.get(l.itemKey) ?? 0) + 1);
  for (const r of rows) {
    if (!r.itemKey || !covered.has(r.itemKey)) continue;
    r.lotsFromSheet = covered.get(r.itemKey);
    r.lot = null;
  }
  return out;
}

/** Lot için kontrol görevi oluşacak mı (önizleme sayısı; uygulamada hane tercihi de dikkate alınır). */
export function sheetLotHasCheck(lot: PlannedLot, items: PlannedItem[], catalog: CatalogEntry[]): boolean {
  if (lot.action !== "create" || !IN_STOCK_STATUSES.includes(lot.status)) return false;
  const item = lot.itemKey ? items.find((i) => i.key === lot.itemKey) : undefined;
  const entry = catalog.find((c) => c.slug === lot.catalogSlug && Boolean(c.householdId) === (lot.scope === "household"));
  const kind = item?.checkKind ?? entry?.checkKind ?? null;
  const interval = item?.checkIntervalDays ?? entry?.checkIntervalDays ?? null;
  return Boolean(kind && interval);
}

/** Konum ve ürün adlarını karşılaştırma anahtarı. */
export function nameKey(s: string | null | undefined): string {
  return s ? normalizeTr(s).replace(/\s+/g, " ").trim() : "";
}
