/** Plana sayılmayan kayıtlar (SPEC §5.4): bulma ve kaydı doğru kaleme bağlama. */
import { and, eq, inArray, sql } from "drizzle-orm";
import { TASK_CATEGORY } from "@/lib/catalog/buyable";
import type { Db } from "@/lib/db/client";
import { catalogItem, lot, product } from "@/lib/db/schema";
import type { SettledListItem } from "@/lib/list-settle";
import { receiptTextOf } from "@/lib/paste/match";
import { findUncounted, type UncountedLot } from "@/lib/plan/uncounted";
import { listLots } from "./inventory";
import { settleListForLot } from "./list";
import { updateLot } from "./lots";
import type { HouseholdModel } from "./model";
import { ensureProduct } from "./paste";
import type { PlanStock } from "./targets";

export async function uncountedLots(db: Db, model: HouseholdModel, stock: PlanStock, today: string): Promise<UncountedLot[]> {
  const rows = await listLots(db, model.household.id, today);
  return findUncounted({
    lines: stock.lines,
    evacuation: stock.plan.evacuation,
    items: model.catalog
      .filter((c) => c.item.category !== TASK_CATEGORY)
      .map(({ item: i }) => ({ id: i.id, slug: i.slug, name: i.name, category: i.category, unit: i.unit, packUnit: i.packUnit, own: !!i.householdId })),
    lots: rows.map((r) => ({
      id: r.lot.id,
      title: r.title,
      receiptText: receiptTextOf(r.lot.note),
      itemId: r.item.id,
      itemName: r.item.name,
      category: r.item.category,
      quantity: r.lot.quantity,
      unit: r.lot.unit,
      location: r.location?.name ?? null,
      inBag: r.lot.status === "in_bag",
      notItemIds: r.lot.notItemIds,
    })),
  });
}

/** Kullanıcıya olduğu gibi gösterilebilecek hata. */
export class CountTowardError extends Error {}

export interface CountTowardResult {
  /** "Geri al" için kaydın önceki kalemi ve ürünü */
  prev: { catalogItemId: string; productId: string | null };
  settled: SettledListItem[];
}

/** Kaydı plandaki kaleme bağlar. Miktar, tarih, konum kalır; kayıt envanterde eski adıyla görünmeye devam eder. */
export async function countLotToward(db: Db, householdId: string, userId: string | null, lotId: string, itemId: string): Promise<CountTowardResult> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ lot, item: catalogItem, product })
      .from(lot)
      .innerJoin(catalogItem, eq(catalogItem.id, lot.catalogItemId))
      .leftJoin(product, eq(product.id, lot.productId))
      .where(and(eq(lot.id, lotId), eq(lot.householdId, householdId), inArray(lot.status, ["active", "opened", "in_bag"])));
    if (!row) throw new CountTowardError("Bu kayıt artık stokta değil.");
    const [to] = await tx.select().from(catalogItem).where(eq(catalogItem.id, itemId));
    if (!to || (to.householdId && to.householdId !== householdId) || to.category === TASK_CATEGORY) throw new CountTowardError("Kalem bulunamadı.");
    const productId = row.product?.id ?? (await ensureProduct(tx, householdId, to, row.item.name));
    const { lot: updated } = await updateLot(tx, householdId, userId, lotId, { catalogItemId: to.id, productId });
    return {
      prev: { catalogItemId: row.lot.catalogItemId, productId: row.lot.productId },
      settled: await settleListForLot(tx, householdId, userId, updated),
    };
  });
}

/**
 * Yanlış öneriyi gizler ya da geri getirir. Kaydın kendisi (miktar, sürüm, geçmiş) değişmez; gizleme bütün hanede geçerlidir.
 * Dizi tek sorguda değişir: aynı anda gizlenen iki öneri birbirini ezmez.
 */
export async function setSuggestionHidden(db: Db, householdId: string, lotId: string, itemId: string, hidden: boolean): Promise<void> {
  const without = sql`array_remove(${lot.notItemIds}, ${itemId}::uuid)`;
  const rows = await db
    .update(lot)
    .set({ notItemIds: hidden ? sql`array_append(${without}, ${itemId}::uuid)` : without, updatedAt: sql`${lot.updatedAt}` })
    .where(and(eq(lot.id, lotId), eq(lot.householdId, householdId)))
    .returning({ id: lot.id });
  if (!rows.length) throw new CountTowardError("Kayıt bulunamadı.");
}
