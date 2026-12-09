/**
 * Dışa aktarma girdisi (SPEC §5.11): veritabanından bağımsız düz veri.
 * `collectExportData` (lib/export/collect.ts) doldurur, `buildExportWorkbook` / `buildExportCsv` yazar.
 */
import type { StorageHint } from "@/lib/db/schema";
import type { DatePrecision, DateType, LotStatus, Priority } from "@/lib/engine/types";

export type ExportOrderStatus = "placed" | "shipped" | "delivered" | "cancelled";

/** "Liste" sayfasının bir satırı: hanenin takip ettiği bir katalog kalemi. */
export interface ExportListItem {
  slug: string;
  name: string;
  category: string;
  unit: string;
  /** Plandaki hedef (elle üstüne yazım varsa o miktar) */
  target: { quantity: number; unit: string; isOverride: boolean } | null;
  /** Tercih edilen mağaza (hane tercihi ya da katalog) */
  source: string | null;
  storageHint: StorageHint | null;
  priority: Priority;
  /** Aktif (stokta, açılmış, çantada) lotu var mı → "Tamam" */
  inStock: boolean;
  /** Aktif lotların en yakın tarihi → "SKT" ve "Kalan gün" */
  earliestExpiry: { iso: string; precision: DatePrecision | null } | null;
  checkIntervalDays: number | null;
  note: string | null;
}

/** "Lotlar" sayfasının bir satırı. */
export interface ExportLot {
  itemName: string;
  category: string;
  productName: string | null;
  quantity: number;
  unit: string;
  dateType: DateType;
  expiresOn: string | null;
  precision: DatePrecision | null;
  location: string | null;
  status: LotStatus;
  note: string | null;
}

export interface ExportOrderLine {
  title: string;
  quantity: number;
  amount: number | null;
  eta: string | null;
  receivedOn: string | null;
  /** Karşıladığı katalog kaleminin adı ("Listedeki kalem") */
  itemName: string | null;
}

export interface ExportOrder {
  site: string;
  orderNo: string | null;
  orderedOn: string | null;
  status: ExportOrderStatus;
  note: string | null;
  lines: ExportOrderLine[];
}

export interface ExportData {
  householdName: string | null;
  planName: string | null;
  /** "Miktar (N gün)" başlığı */
  planDays: number | null;
  /** YYYY-MM-DD; "Kalan gün" bu güne göre hesaplanır */
  today: string;
  items: ExportListItem[];
  lots: ExportLot[];
  orders: ExportOrder[];
}
