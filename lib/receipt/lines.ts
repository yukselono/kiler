/**
 * Fiş okumasının istemci ve sunucu ortak tipleri ve saf yardımcıları (lib/ai/receipt.ts modeli çağırır; bu dosya
 * Anthropic SDK'sını içermez, tarayıcı paketine girebilir).
 */
import type { PackUnit } from "@/lib/barcode/units";

export const RECEIPT_MAX_IMAGES = 3;
/** Fiş uzun ve yazısı küçük: etiketten daha büyük gönderilir (yüksek çözünürlüklü modeller 2576 px'e kadar okur). */
export const RECEIPT_MAX_EDGE = 2400;

export interface ReceiptLine {
  text: string;
  name: string | null;
  brand: string | null;
  count: number;
  packSize: number | null;
  packUnit: PackUnit | null;
  totalPrice: number | null;
  catalogItemId: string | null;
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
 * hedefin birimine motor çevirir (lib/engine/gap.ts; "adet" için katalog paketinden).
 */
export function receiptLineQuantity(l: Pick<ReceiptLine, "count" | "packSize" | "packUnit">): { quantity: number; unit: string } {
  if (l.packSize !== null && l.packUnit) {
    const q = l.count * l.packSize;
    return { quantity: Math.round(q * 1000) / 1000, unit: l.packUnit };
  }
  return { quantity: l.count, unit: "adet" };
}
