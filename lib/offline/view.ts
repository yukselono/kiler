/**
 * Tur ekranının saf görünüm yardımcıları: lot başlığı, sıralama, "tarih yok" kuralı, −/+ adımı.
 */
import { needsDate } from "@/lib/inventory/status";
import { convertUnit, isCountUnit, normalizeUnit } from "@/lib/engine/units";
import { formatNumber } from "@/lib/i18n/tr";
import { productTitle } from "@/lib/inventory/title";
import type { OfflineCatalogItem, OfflineLot, OfflineProduct } from "./db";

export type DatedType = "STT" | "TETT" | "SKT";
export const DATED_TYPES: readonly DatedType[] = ["TETT", "STT", "SKT"];

export interface TourLot {
  lot: OfflineLot;
  item: OfflineCatalogItem | null;
  product: OfflineProduct | null;
  /** Kartın başlığı: ürün (marka + ad) ya da kalem adı */
  title: string;
  /** Ürün varsa kalem adı ve paket boyutu */
  subtitle: string | null;
}

export function packText(p: Pick<OfflineProduct, "packSize" | "packUnit"> | null | undefined): string | null {
  if (!p?.packSize || !p.packUnit) return null;
  return `${formatNumber(p.packSize, 2)} ${p.packUnit}`;
}

export function lotTitle(item: OfflineCatalogItem | null, product: OfflineProduct | null): string {
  if (product) return productTitle(product);
  return item?.name ?? "Bilinmeyen kalem";
}

export function toTourLot(lot: OfflineLot, item: OfflineCatalogItem | null, product: OfflineProduct | null): TourLot {
  const pack = packText(product);
  return {
    lot,
    item,
    product,
    title: lotTitle(item, product),
    subtitle: product ? [item?.name, pack].filter(Boolean).join(" · ") || null : null,
  };
}

const collator = new Intl.Collator("tr-TR", { sensitivity: "base", numeric: true });

/** Kararlı sıra: başlık, sonra tarih (tarih girildikçe kartlar yer değiştirmesin diye tarihe göre değil). */
export function sortTourLots(list: TourLot[]): TourLot[] {
  return [...list].sort(
    (a, b) =>
      collator.compare(a.title, b.title) ||
      (a.lot.expiresOn ?? "9999").localeCompare(b.lot.expiresOn ?? "9999") ||
      a.lot.createdAt.localeCompare(b.lot.createdAt) ||
      a.lot.id.localeCompare(b.lot.id),
  );
}

/** Tarih gerektiren ama tarihi girilmemiş lot ("Tarih yok" rozeti). */
export function lotMissingDate(lot: Pick<OfflineLot, "dateType" | "expiresOn">, item: Pick<OfflineCatalogItem, "dateTypeDefault"> | null): boolean {
  return !lot.expiresOn && needsDate(lot.dateType, item?.dateTypeDefault ?? "none");
}

/** Tarih girerken önerilen tür: lotun türü, yoksa kalemin varsayılanı (gıda → TETT, gıda dışı → SKT). */
export function defaultDateType(lot: Pick<OfflineLot, "dateType"> | null, item: Pick<OfflineCatalogItem, "dateTypeDefault"> | null): DatedType {
  const t = lot?.dateType;
  if (t === "STT" || t === "TETT" || t === "SKT") return t;
  const d = item?.dateTypeDefault;
  if (d === "STT" || d === "TETT" || d === "SKT") return d;
  return "SKT";
}

type PackLike = { packSize: number | null; packUnit: string | null } | null | undefined;

/** Sırayla ilk çevrilebilen paket boyutu `unit` cinsinden (ürünün paketi önce, sonra kalemin); yoksa null. */
export function packIn(unit: string, ...packs: PackLike[]): number | null {
  for (const p of packs) {
    if (!p?.packSize || !p.packUnit) continue;
    const v = convertUnit(p.packSize, p.packUnit, unit);
    if (v && v > 0) return roundQty(v);
  }
  return null;
}

/**
 * −/+ adımı: sayım birimlerinde (adet, rulo, kutu…) 1; ölçü birimlerinde (L, g…) bir paket — ürünün
 * paketi lotun biriminde ifade edilebiliyorsa o, değilse kalemin paketi (5 L su → 5), o da yoksa 1.
 * Çağrı: `quantityStep(lot.unit, product, item)`.
 */
export function quantityStep(lotUnit: string, ...packs: PackLike[]): number {
  if (isCountUnit(lotUnit)) return 1;
  return packIn(lotUnit, ...packs) ?? 1;
}

/**
 * Turda yeni lot eklerken birim, adım ve başlangıç miktarı (bir paket):
 * - Kalori ile ölçülen kalemler (konserve, kuru gıda…) paket adediyle sayılır ("adet"); motor ürünün
 *   paket boyutu ve katalogdaki kalori yoğunluğuyla kaloriye çevirir.
 * - Sayım birimi (adet, rulo…): kalemin birimi; paket aynı birimdeyse başlangıç = paket içeriği (4'lü pil → 4).
 * - Ölçü birimi (L, g…): kalemin birimi, adım = bir paket (5 L su → 5).
 */
export function defaultLotUnit(
  item: Pick<OfflineCatalogItem, "unit" | "packSize" | "packUnit">,
  pack: PackLike,
): { unit: string; step: number; initial: number } {
  const unit = normalizeUnit(item.unit) || "adet";
  if (unit === "kcal") return { unit: "adet", step: 1, initial: 1 };
  const inUnit = packIn(unit, pack, item);
  if (isCountUnit(unit)) return { unit, step: 1, initial: inUnit && inUnit >= 1 ? inUnit : 1 };
  if (inUnit) return { unit, step: inUnit, initial: inUnit };
  return { unit, step: 1, initial: 1 };
}

/** Ondalık hataları temizler: 0.1 + 0.2 → 0.3 */
export function roundQty(n: number): number {
  return Math.round(n * 1000) / 1000;
}
