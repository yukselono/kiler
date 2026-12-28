/** Stok kaydı → motor girdisi (saf): plan, "Kaç gün dayanırız?" ve envanterdeki toplamlar aynı miktarı sayar. */
import type { CatalogItem, Lot, Product } from "@/lib/db/schema";
import type { LotInput } from "@/lib/engine/types";
import { receiptTextOf } from "@/lib/paste/match";
import { type FoodFacts, type FoodNames, withFoodPack } from "./food-pack";

export type StockProduct = Pick<Product, "brand" | "name" | "packSize" | "packUnit" | "kcalPerPack" | "valveType">;
export type StockItem = Pick<CatalogItem, "slug" | "unit" | "category" | "ruleKey">;

/** Paket bilgisinin arandığı yazılar; yapay zekâ yanıtının anahtarı da bunlardır, kayıtta yazdığı gibi kalır. */
export const packNames = (l: Pick<Lot, "note">, p: Pick<Product, "brand" | "name"> | null): FoodNames => ({
  product: p ? [p.brand, p.name].filter(Boolean).join(" ") : null,
  receipt: receiptTextOf(l.note),
});

export function stockLotInput(l: Lot, p: StockProduct | null, item: StockItem, facts: FoodFacts): LotInput {
  const input: LotInput = {
    id: l.id,
    slug: item.slug,
    quantity: l.quantity,
    unit: l.unit,
    status: l.status,
    dateType: l.dateType,
    expiresOn: l.expiresOn,
    openedOn: l.openedOn,
    useWithinDaysAfterOpen: l.useWithinDaysAfterOpen,
    product: p ? { packSize: p.packSize, packUnit: p.packUnit, kcalPerPack: p.kcalPerPack } : null,
    locationId: l.locationId,
    needsCheck: l.needsCheck,
    valveType: p?.valveType ?? null,
  };
  return withFoodPack(input, item, packNames(l, p), facts);
}
