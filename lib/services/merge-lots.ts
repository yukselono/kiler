/**
 * Aynı ürünün ayrı kayıtlarını birleştirme ve geri alma (SPEC §5.4). Kayıt silinmez: miktar en eski kayda geçer, diğerleri
 * stoktan çıkar. Böylece geçmiş, "Geri al" ve çevrimdışı cihazlar (değişen satırları alır) doğru kalır.
 */
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/lib/db/client";
import { catalogItem, lot, product } from "@/lib/db/schema";
import { duplicateGroups, totalQuantity } from "@/lib/inventory/duplicates";
import { optionalIsoDate } from "@/lib/schemas";
import { lotFields, updateLot } from "./lots";

export const mergeUndoSchema = z
  .array(z.object({ lotId: z.uuid(), status: lotFields.status, quantity: lotFields.quantity, price: lotFields.price, acquiredOn: optionalIsoDate }))
  .min(1)
  .max(2000);
export type MergeUndo = z.input<typeof mergeUndoSchema>;

export interface MergeResult {
  /** Kaç ürün tek kayda indi */
  products: number;
  /** Stoktan çıkan fazla kayıt sayısı */
  removed: number;
  prev: MergeUndo;
}

export async function mergeDuplicateLots(db: Db, householdId: string, userId: string | null): Promise<MergeResult> {
  return db.transaction(async (tx) => {
    const rows = await tx
      .select({ lot, item: catalogItem, product })
      .from(lot)
      .innerJoin(catalogItem, eq(catalogItem.id, lot.catalogItemId))
      .leftJoin(product, eq(product.id, lot.productId))
      .where(and(eq(lot.householdId, householdId), inArray(lot.status, ["active", "in_bag"])))
      .for("update", { of: lot });
    const groups = duplicateGroups(rows);
    const prev: MergeUndo = [];
    let removed = 0;
    for (const g of groups) {
      const [keep, ...rest] = g.map((r) => r.lot);
      for (const l of g) prev.push({ lotId: l.lot.id, status: l.lot.status, quantity: l.lot.quantity, price: l.lot.price, acquiredOn: l.lot.acquiredOn });
      const prices = g.map((r) => r.lot.price);
      const days = g.flatMap((r) => r.lot.acquiredOn ?? []).sort();
      await updateLot(
        tx,
        householdId,
        userId,
        keep.id,
        {
          quantity: totalQuantity(g),
          // Birinin tutarı bilinmiyorsa toplam da bilinmez
          price: prices.some((p) => p === null) ? null : Math.round(prices.reduce<number>((s, p) => s + p!, 0) * 100) / 100,
          acquiredOn: days[0] ?? null,
        },
        { action: "merge" },
      );
      for (const l of rest) {
        await updateLot(tx, householdId, userId, l.id, { quantity: 0, status: "consumed" }, { action: "merge" });
        removed++;
      }
    }
    return { products: groups.length, removed, prev };
  });
}

/** Birleştirmeden önceki miktar, durum, tutar ve alış günü geri gelir. */
export async function undoMerge(db: Db, householdId: string, userId: string | null, raw: MergeUndo): Promise<void> {
  const prev = mergeUndoSchema.parse(raw);
  await db.transaction(async (tx) => {
    const own = new Set(
      (
        await tx
          .select({ id: lot.id })
          .from(lot)
          .where(and(eq(lot.householdId, householdId), inArray(lot.id, prev.map((p) => p.lotId))))
      ).map((r) => r.id),
    );
    for (const { lotId, ...before } of prev) if (own.has(lotId)) await updateLot(tx, householdId, userId, lotId, before, { action: "merge" });
  });
}
