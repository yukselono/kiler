/**
 * İçe aktarma (SPEC §5.11) için ortak tipler.
 *
 * Akış: dosya → `readImportFile` (ham satırlar) → `planImport` (kuru çalıştırma, önizleme) →
 * onay → `applyImport` (tek işlemde yazar) → `ImportReport`.
 *
 * `ImportPlan` yalnızca JSON'a çevrilebilir değerler içerir (Date yok), böylece önizleme
 * ekranına olduğu gibi gönderilebilir.
 */
import type { CheckKind } from "@/lib/catalog/seed";
import type { StorageHint } from "@/lib/db/schema";
import type { DatePrecision, DateType, LotStatus, Priority } from "@/lib/engine/types";

export type { CheckKind, StorageHint };

/* ------------------------------------------------------------------ */
/* Ham satırlar (lib/import/xlsx.ts)                                   */
/* ------------------------------------------------------------------ */

/** Hücre değeri: exceljs'ten tarih `Date` (UTC gece yarısı), sayı, metin, mantıksal ya da boş. */
export type SheetPrimitive = string | number | boolean | Date | null;

/** "Liste" sayfasının bir satırı (başlık metinlerine göre eşlenmiş sütunlar). */
export interface RawListRow {
  /** Tablodaki gerçek satır numarası (1'den başlar) */
  rowNumber: number;
  category: string | null;
  /** Kategori hücresi boştu; üstteki bölüm başlığından alındı */
  categoryFromSection?: boolean;
  product: string | null;
  /** "Miktar (14 gün)": metin ya da sayı hücresi */
  quantity: string | number | null;
  source: string | null;
  storage: string | null;
  priority: string | null;
  done: SheetPrimitive;
  skt: SheetPrimitive;
  /** SKT hücresinin sayı biçimi (xlsx), ör. "mm/yyyy" → ay hassasiyeti */
  sktFormat?: string | null;
  check: string | null;
  note: string | null;
}

/** "Siparişler" sayfasının bir satırı. */
export interface RawOrderRow {
  rowNumber: number;
  title: string | null;
  quantity: SheetPrimitive;
  amount: SheetPrimitive;
  /** "Listedeki kalem": Liste sayfasındaki ürün adı */
  listItem: string | null;
  eta: SheetPrimitive;
  status: string | null;
  site: string | null;
  orderNo: string | null;
  orderedOn: SheetPrimitive;
}

/**
 * "Lotlar" sayfasının bir satırı (dışa aktarmanın Lotlar sayfası: Kalem, Ürün, Miktar, Birim, Tarih türü,
 * Tarih, Hassasiyet, Konum, Durum, Not).
 */
export interface RawLotRow {
  rowNumber: number;
  /** Katalog kalemi adı */
  item: string | null;
  /** Ürün (marka + ad) */
  product: string | null;
  quantity: SheetPrimitive;
  unit: string | null;
  dateType: string | null;
  date: SheetPrimitive;
  /** Tarih hücresinin sayı biçimi (xlsx) */
  dateFormat?: string | null;
  precision: string | null;
  location: string | null;
  status: string | null;
  note: string | null;
}

/** İçe alınmayan ama raporda görünen satır (bölüm başlığı, toplam satırı, açıklama…). */
export interface IgnoredRow {
  sheet: string;
  rowNumber: number;
  reason: string;
  text: string;
}

export interface ParsedImportFile {
  format: "xlsx" | "csv";
  listSheet: string | null;
  ordersSheet: string | null;
  listHeaderRow: number | null;
  ordersHeaderRow: number | null;
  listRows: RawListRow[];
  orderRows: RawOrderRow[];
  /** "Lotlar" sayfası (yalnızca xlsx; yoksa null / boş) */
  lotsSheet?: string | null;
  lotRows?: RawLotRow[];
  ignoredRows: IgnoredRow[];
  warnings: string[];
}

/* ------------------------------------------------------------------ */
/* Katalog girdisi                                                     */
/* ------------------------------------------------------------------ */

/**
 * Planlamada kullanılan katalog kalemi. `catalog_item` satırı ve `toCatalogRow()` çıktısı
 * bu tiple yapısal olarak uyumludur. Hane kalemleri için `householdId` doludur.
 */
export interface CatalogEntry {
  id?: string;
  slug: string;
  name: string;
  category: string;
  unit: string;
  defaultPriority: Priority;
  dateTypeDefault?: "STT" | "TETT" | "SKT" | "none" | null;
  preferredSource?: string | null;
  checkKind?: CheckKind | null;
  checkIntervalDays?: number | null;
  packSize?: number | null;
  packUnit?: string | null;
  kcalPerPack?: number | null;
  storageHint?: StorageHint | null;
  note?: string | null;
  householdId?: string | null;
}

/* ------------------------------------------------------------------ */
/* Plan (kuru çalıştırma)                                              */
/* ------------------------------------------------------------------ */

export interface RowOverride {
  /** "skip": satırı atla; "create": eşleşme olsa da yeni kalem yap */
  action?: "skip" | "create";
  /** Satırı bu katalog kalemine elle eşle */
  catalogSlug?: string;
}

export interface ImportOptions {
  /** Gıda lotlarının tarih türü (toplu değiştirilebilir). Varsayılan TETT. */
  foodDateType?: "TETT" | "STT";
  /** Gıda dışı lotların tarih türü. Varsayılan SKT. */
  otherDateType?: "SKT";
  /** Satır numarası → elle düzeltme (önizleme ekranından) */
  overrides?: Record<number, RowOverride>;
}

export type RowAction = "match" | "create" | "skip";

export interface QuantityPlan {
  /** Hücredeki metin */
  raw: string | null;
  /** Metinden okunan ana değer */
  parsed: { value: number; unit: string | null } | null;
  /** Kalemin biriminde hedef (override) */
  target: { quantity: number; unit: string; estimated: boolean } | null;
  /** Hedefe çevrilemeyen metin (not olarak saklanır) */
  note: string | null;
}

export interface LotProposal {
  quantity: number;
  unit: string;
  expiresOn: string | null;
  precision: DatePrecision | null;
  dateType: DateType;
  /** Miktar bilinmiyor: yer tutucu lot (needsCheck = true) */
  placeholder: boolean;
  needsCheck: boolean;
  note: string | null;
}

export interface MatchCandidateInfo {
  slug: string;
  name: string;
  category: string;
  score: number;
}

export interface PlannedRow {
  rowNumber: number;
  /** Tablodaki ürün adı */
  name: string;
  /** Kanonik kategori (ya da tablodaki metin) */
  category: string | null;
  action: RowAction;
  /** Atlanma nedeni */
  reason?: string;
  /** `items` içindeki anahtar ("cat:<slug>" ya da "new:<slug>") */
  itemKey: string | null;
  slug: string | null;
  /** Eşleşen kalem (action = match) */
  match?: { slug: string; name: string; score: number; manual: boolean };
  /** Önizlemede gösterilecek en iyi adaylar */
  candidates: MatchCandidateInfo[];
  quantity: QuantityPlan;
  priority: Priority | null;
  preferredSource: string | null;
  storageHint: StorageHint | null;
  checkIntervalDays: number | null;
  note: string | null;
  done: boolean;
  lot: LotProposal | null;
  /** Kalemin lotları "Lotlar" sayfasından geliyor; satırın kendi lot önerisi kullanılmaz */
  lotsFromSheet?: number;
  warnings: string[];
}

/** Bir katalog kalemine (mevcut ya da yeni) düşen satırların birleşimi. */
export interface PlannedItem {
  key: string;
  kind: "existing" | "new";
  /** Mevcut kalem genel katalogdan mı, hanenin kendi kalemi mi; yeni kalemler hep "household" */
  scope: "global" | "household";
  slug: string;
  name: string;
  category: string;
  unit: string;
  /** Bu kaleme düşen tablo satırları */
  rows: number[];
  defaultPriority: Priority;
  dateTypeDefault: "STT" | "TETT" | "SKT" | "none";
  checkKind: CheckKind | null;
  /** Tablodan gelen tercihler (null: tabloda yok) */
  priority: Priority | null;
  preferredSource: string | null;
  storageHint: StorageHint | null;
  checkIntervalDays: number | null;
  note: string | null;
  /** Plan hedefi üstüne yazımı (target.override) */
  target: { quantity: number; unit: string; note: string | null } | null;
  warnings: string[];
}

export type OrderStatus = "placed" | "shipped" | "delivered" | "cancelled";

export interface PlannedOrderLine {
  rowNumber: number;
  title: string;
  quantity: number;
  amount: number | null;
  eta: string | null;
  receivedOn: string | null;
  status: OrderStatus;
  /** Karşıladığı katalog kalemi (yeni kalemlerde "h-…") */
  catalogSlug: string | null;
  /** Bu planın `items` anahtarı (kalem bu içe aktarmada da varsa) */
  itemKey: string | null;
  /**
   * list: "Listedeki kalem" Liste satırlarından biriyle eşleşti ·
   * catalog: "Listedeki kalem" doğrudan katalogla eşleşti ·
   * title: ürün adından (Liste satırı ya da katalog, puan ≥ 0,8)
   */
  matchedVia: "list" | "catalog" | "title" | null;
  warnings: string[];
}

export interface PlannedOrder {
  key: string;
  site: string;
  orderNo: string | null;
  orderedOn: string | null;
  status: OrderStatus;
  note: string | null;
  /** Satır tutarları toplamı (2 hane) */
  total: number;
  lines: PlannedOrderLine[];
}

/** "Lotlar" sayfasından bir lot (dışa aktarılmış dosyayı geri yükleme). */
export interface PlannedLot {
  rowNumber: number;
  /** Tablodaki kalem adı */
  itemName: string;
  action: "create" | "skip";
  /** Atlanma nedeni */
  reason?: string;
  /** Bu planın `items` anahtarı (kalem bu içe aktarmada da varsa) */
  itemKey: string | null;
  /** Kalem slug'ı ve kapsamı (genel katalog ya da hanenin kendi kalemi) */
  catalogSlug: string | null;
  scope: "global" | "household" | null;
  /** Eşleşen kalemin adı */
  matchedName: string | null;
  /** list: Liste sayfasındaki satır · catalog: katalogda aynı ad · fuzzy: benzer ad (puan ≥ 0,8) */
  matchedVia: "list" | "catalog" | "fuzzy" | null;
  product: string | null;
  quantity: number;
  unit: string;
  dateType: DateType;
  expiresOn: string | null;
  precision: DatePrecision | null;
  /** Konum adı (boşsa konumsuz) */
  location: string | null;
  status: LotStatus;
  needsCheck: boolean;
  note: string | null;
  warnings: string[];
}

export interface ImportSummary {
  /** İçe alınmaya aday Liste satırı sayısı = matched + created + skipped */
  listRows: number;
  matched: number;
  created: number;
  skipped: number;
  /** Oluşturulacak farklı yeni kalem sayısı */
  newItems: number;
  targets: number;
  /** Tüm lot önerileri (Liste satırları + Lotlar sayfası) */
  lots: number;
  /** Bunların "Lotlar" sayfasından gelenleri */
  sheetLots: number;
  placeholderLots: number;
  checks: number;
  orders: number;
  lines: number;
  ordersTotal: number;
  /** Başlık/toplam/açıklama satırları */
  ignoredRows: number;
  warnings: number;
}

export interface ImportPlan {
  version: 1;
  options: { foodDateType: "TETT" | "STT"; otherDateType: "SKT" };
  rows: PlannedRow[];
  items: PlannedItem[];
  orders: PlannedOrder[];
  /** "Lotlar" sayfası satırları */
  lots: PlannedLot[];
  ignored: IgnoredRow[];
  /** Satıra bağlı olmayan uyarılar */
  warnings: string[];
  summary: ImportSummary;
}

/* ------------------------------------------------------------------ */
/* Rapor (lib/import/apply.ts)                                         */
/* ------------------------------------------------------------------ */

export interface ImportMessage {
  sheet: "Liste" | "Lotlar" | "Siparişler" | null;
  rowNumber: number | null;
  level: "info" | "warning";
  text: string;
}

export interface ImportReport {
  /** Yeni kalem olan satırlar */
  added: number;
  /** Mevcut kaleme eşleşen satırlar */
  matched: number;
  /** Atlanan satırlar */
  skipped: number;
  /** Oluşturulan hane kalemi (catalog_item) sayısı */
  itemsCreated: number;
  /** Yazılan tercih (catalog_pref) ya da güncellenen hane kalemi sayısı */
  prefsUpdated: number;
  targetsSet: number;
  lotsCreated: number;
  /** Zaten stok olduğu (Liste) ya da aynı lot kayıtlı olduğu (Lotlar) için oluşturulmayan lotlar */
  lotsSkipped: number;
  /** Lotlar sayfasındaki adla oluşturulan konum ve ürün sayısı */
  locationsCreated: number;
  productsCreated: number;
  checksCreated: number;
  ordersCreated: number;
  /** Zaten kayıtlı olduğu için atlanan siparişler */
  ordersSkipped: number;
  linesCreated: number;
  /** Oluşturulan satırların tutar toplamı (2 hane) */
  ordersTotal: number;
  messages: ImportMessage[];
}
