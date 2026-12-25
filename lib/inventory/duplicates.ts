/**
 * Aynı ürünün ayrı kayıtları (saf; SPEC §5.4): aynı ürün, birim, konum ve son tarih. Tarihi boş kayıt, tarihli olana
 * katılır; birden çok tarih varsa en yakınına (erken uyarmak, geç uyarmaktan iyidir). İki farklı tarih birleşmez, çünkü
 * önce hangisinin tüketileceği bellidir; açılmış paket de ayrı kalır.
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

/** Tarih dışında her şeyi aynı olan kayıtların anahtarı */
function productKey({ lot: l, product: p }: DuplicateRow): string | null {
  if ((l.status !== "active" && l.status !== "in_bag") || !(l.quantity > 0) || l.openedOn) return null;
  const same = p
    ? [normalizeForMatch([p.brand, p.name].filter(Boolean).join(" ")), p.packSize, p.packUnit, p.kcalPerPack, p.valveType]
    : normalizeForMatch(receiptTextOf(l.note) ?? "");
  const ownNote = l.note && !FROM_RECEIPT.test(l.note.trim()) ? l.note.trim() : "";
  return JSON.stringify([l.catalogItemId, l.unit, l.status, l.locationId, l.needsCheck, ownNote, same]);
}

function groupBy<T>(rows: readonly T[], key: (r: T) => string | null): T[][] {
  const groups = new Map<string, T[]>();
  for (const r of rows) {
    const k = key(r);
    if (k !== null) groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  return [...groups.values()];
}

/** Aynı ürünün kayıtlarını son tarihe göre ayırır; tarihsizler en yakın tarihe katılır. */
function byDate<T extends DuplicateRow>(rows: readonly T[]): T[][] {
  const undated = rows.filter((r) => !r.lot.expiresOn);
  const dated = groupBy(
    rows.filter((r) => r.lot.expiresOn),
    (r) => JSON.stringify([r.lot.expiresOn, r.lot.dateType, r.lot.datePrecision]),
  ).sort((a, b) => (a[0].lot.expiresOn! < b[0].lot.expiresOn! ? -1 : 1));
  if (!dated.length) return [undated];
  return [[...dated[0], ...undated], ...dated.slice(1)];
}

/** Birleşebilecek kayıt grupları. Başta kalacak kayıt durur: tarihi olanlardan (yoksa hepsinden) en eskisi. */
export function duplicateGroups<T extends DuplicateRow>(rows: readonly T[]): T[][] {
  return groupBy(rows, productKey)
    .flatMap(byDate)
    .filter((g) => g.length > 1)
    .map((g) =>
      [...g].sort(
        (a, b) =>
          Number(!a.lot.expiresOn) - Number(!b.lot.expiresOn) || a.lot.createdAt.getTime() - b.lot.createdAt.getTime() || (a.lot.id < b.lot.id ? -1 : 1),
      ),
    );
}

export const totalQuantity = (rows: readonly DuplicateRow[]): number => Math.round(rows.reduce((s, r) => s + r.lot.quantity, 0) * 1000) / 1000;
