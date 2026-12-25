/** Formlar için hafif katalog/ürün listeleri. */
import { asc, eq, isNull, or } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { product } from "@/lib/db/schema";
import { loadCatalog } from "./model";

export async function catalogOptions(db: Db, householdId: string) {
  const entries = await loadCatalog(db, householdId);
  return entries.map((e) => ({
    id: e.item.id,
    slug: e.item.slug,
    name: e.item.name,
    category: e.item.category,
    unit: e.item.unit,
    dateTypeDefault: e.item.dateTypeDefault,
    packSize: e.item.packSize,
    packUnit: e.item.packUnit,
    priority: e.priority,
    store: e.store,
    valveType: e.item.valveType,
    ruleKey: e.item.ruleKey,
    kcalPerPack: e.item.kcalPerPack,
    custom: e.item.householdId !== null,
  }));
}

/** Stoğa eklenebilen kalemler (görevler stoğa girmez): sipariş teslimi ve listeden stoğa geçirme çekmecesi için. */
export async function stockOptions(db: Db, householdId: string) {
  return (await catalogOptions(db, householdId))
    .filter((c) => c.category !== "Yapılacak")
    .map(({ id, slug, name, category, unit, dateTypeDefault, packSize, packUnit }) => ({ id, slug, name, category, unit, dateTypeDefault, packSize, packUnit }));
}

export async function productOptions(db: Db, householdId: string) {
  return db
    .select({
      id: product.id,
      catalogItemId: product.catalogItemId,
      brand: product.brand,
      name: product.name,
      packSize: product.packSize,
      packUnit: product.packUnit,
      kcalPerPack: product.kcalPerPack,
      valveType: product.valveType,
      barcode: product.barcode,
      householdId: product.householdId,
    })
    .from(product)
    .where(or(isNull(product.householdId), eq(product.householdId, householdId)))
    .orderBy(asc(product.name));
}

