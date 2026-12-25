/**
 * Fiş okumasının istemci ve sunucu ortak tipleri ve saf yardımcıları (lib/ai/receipt.ts modeli çağırır; bu dosya
 * Anthropic SDK'sını içermez, tarayıcı paketine girebilir).
 */
import type { PackUnit } from "@/lib/barcode/units";
import { isCountUnit } from "@/lib/engine/units";
import { CATEGORIES } from "@/lib/i18n/tr";

export const RECEIPT_MAX_IMAGES = 3;
/** Fiş uzun ve yazısı küçük: etiketten daha büyük gönderilir (yüksek çözünürlüklü modeller 2576 px'e kadar okur). */
export const RECEIPT_MAX_EDGE = 2400;

/** PDF fatura: tek dosya. Vercel istek gövdesini 4,5 MB'ta keser. */
export const RECEIPT_MAX_PDF_BYTES = 4_000_000;
export const RECEIPT_MAX_PDF_PAGES = 20;

/** Satırın alabileceği kategoriler: görevler ("Yapılacak") stoğa girmez. */
export const RECEIPT_CATEGORIES = CATEGORIES.filter((c) => c !== "Yapılacak");
export type ReceiptCategory = Exclude<(typeof CATEGORIES)[number], "Yapılacak">;

export type ReceiptSource = "fis" | "fatura";

export interface ReceiptLine {
  text: string;
  name: string | null;
  brand: string | null;
  count: number;
  packSize: number | null;
  packUnit: PackUnit | null;
  totalPrice: number | null;
  catalogItemId: string | null;
  /** Her satırda dolu: kalem eşleşmezse bu kategoride yeni hane kalemi açılır */
  category: ReceiptCategory;
  /** Belgede ne olduğu yazmıyor (yalnızca marka ya da seri adı) */
  unclear?: boolean;
}

/** Doğrulanmış okuma: istemciye giden biçim. */
export interface ReceiptReading {
  isReceipt: boolean;
  store: string | null;
  /** YYYY-AA-GG; okunamadıysa, gelecekteyse ya da çok eskiyse null */
  purchasedOn: string | null;
  lines: ReceiptLine[];
  note: string | null;
}

/**
 * Satırın stoktaki miktarı: paket boyutu biliniyorsa adet × boyut, o birimle (2 × 5 L → 10 L); yoksa adet. Birim
 * hedefin birimine motor çevirir (lib/engine/gap.ts; "adet" için katalog paketinden). Katalogdaki gıda kaleminde "100'lü"
 * paket 100 paket değil 1 pakettir; pil ve bez gibi tek tek sayılan ürünlerde adet × içindeki sayı kalır.
 */
export function receiptLineQuantity(l: Pick<ReceiptLine, "count" | "packSize" | "packUnit"> & Partial<Pick<ReceiptLine, "category" | "catalogItemId">>): { quantity: number; unit: string } {
  if (l.packUnit && isCountUnit(l.packUnit) && l.category === "Gıda" && l.catalogItemId) return { quantity: l.count, unit: "paket" };
  if (l.packSize !== null && l.packUnit) {
    const q = l.count * l.packSize;
    return { quantity: Math.round(q * 1000) / 1000, unit: l.packUnit };
  }
  return { quantity: l.count, unit: "adet" };
}
