/**
 * Aynı ürünün ayrı kayıtları (saf; SPEC §5.4). Yalnızca birleşince hiçbir bilgi kaybolmayacak kayıtlar eşleşir: aynı ürün,
 * birim, konum ve son tarih. Tarihi farklı olanlar ayrı kalır, çünkü önce hangisinin tüketileceği bellidir; açılmış
 * paket de ayrı kalır.
 */
import type { CatalogItem, Lot, Product } from "@/lib/db/schema";
import { normalizeForMatch } from "@/lib/import/mapping";
import { receiptTextOf } from "@/lib/paste/match";

export interface DuplicateRow {
  lot: Lot;
  item: Pick<CatalogItem, "id" | "name">;
  product: Pick<Product, "brand" | "name" | "packSize" | "packUnit" | "kcalPerPack" | "valveType"> | null;
}

/** "Fiş (Migros)" ya da "Fatura: …": kaydın kaynağı, kullanıcının notu değil */
const FROM_RECEIPT = /^(?:Fiş|Fatura)(?: \([^)]*\))?(?:: .+)?$/;

function duplicateKey({ lot: l, product: p }: DuplicateRow): string | null {
  if ((l.status !== "active" && l.status !== "in_bag") || !(l.quantity > 0) || l.openedOn) return null;
  const same = p
    ? [normalizeForMatch([p.brand, p.name].filter(Boolean).join(" ")), p.packSize, p.packUnit, p.kcalPerPack, p.valveType]
    : normalizeForMatch(receiptTextOf(l.note) ?? "");
  const ownNote = l.note && !FROM_RECEIPT.test(l.note.trim()) ? l.note.trim() : "";
  return JSON.stringify([l.catalogItemId, l.unit, l.status, l.locationId, l.dateType, l.expiresOn, l.datePrecision, l.needsCheck, ownNote, same]);
}

/** Birleşebilecek kayıt grupları; her grupta en eski kayıt başta (o kalır). */
export function duplicateGroups<T extends DuplicateRow>(rows: readonly T[]): T[][] {
  const groups = new Map<string, T[]>();
  for (const r of rows) {
    const key = duplicateKey(r);
    if (key) groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return [...groups.values()]
    .filter((g) => g.length > 1)
    .map((g) => [...g].sort((a, b) => a.lot.createdAt.getTime() - b.lot.createdAt.getTime() || (a.lot.id < b.lot.id ? -1 : 1)));
}

export const totalQuantity = (rows: readonly DuplicateRow[]): number => Math.round(rows.reduce((s, r) => s + r.lot.quantity, 0) * 1000) / 1000;
