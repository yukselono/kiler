/**
 * Çevrimdışı veriden (IndexedDB eşlemesi) tarif girdisi: kesinti modunda sunucuya gitmeden tarif önermek için.
 * Saf; tarayıcıda çalışır.
 */
import { effectiveExpiry } from "@/lib/inventory/status";
import { productTitle } from "@/lib/inventory/title";
import type { OfflineCatalogItem, OfflineLot, OfflineProduct } from "@/lib/offline/db";
import type { PantryLot } from "./rank";

export function offlinePantryLots(data: {
  lots: OfflineLot[];
  catalogById: Map<string, OfflineCatalogItem>;
  productById: Map<string, OfflineProduct>;
}): PantryLot[] {
  const out: PantryLot[] = [];
  for (const l of data.lots) {
    if (l.status === "in_bag") continue;
    const item = data.catalogById.get(l.catalogItemId);
    if (!item || item.category !== "Gıda") continue;
    const product = l.productId ? data.productById.get(l.productId) : undefined;
    const productName = product ? productTitle(product) : "";
    const detail = [productName, l.note ?? ""].filter(Boolean).join(" ").trim();
    out.push({
      id: l.id,
      slug: item.slug,
      category: item.category,
      title: productName || item.name,
      detail: detail || null,
      expiry: effectiveExpiry(l),
      dateType: l.dateType,
    });
  }
  return out;
}
