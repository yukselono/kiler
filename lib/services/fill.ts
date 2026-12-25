/** Eksik kayıtların bulunan ürünle tamamlanması ve geri alınması (SPEC §5.24). */
import { and, eq, inArray, notExists } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/lib/db/client";
import { lot, orderLine, product } from "@/lib/db/schema";
import { getLot, INACTIVE_STATUSES, updateLot } from "./lots";
import { createProduct, type ProductCreateInput, productFields } from "./products";

const { name, brand, packSize, packUnit, kcalPerPack, url } = productFields;

export const fillInputSchema = z
  .array(
    z.object({
      lotId: z.uuid(),
      version: z.number().int().min(0),
      quantity: z.number().positive("Miktar sıfırdan büyük olmalı.").max(1_000_000),
      unit: z.string().trim().min(1).max(20),
      product: z.object({ name, brand, packSize, packUnit, kcalPerPack, url }),
    }),
  )
  .min(1)
  .max(100);
export type FillInput = z.input<typeof fillInputSchema>;

export const fillUndoSchema = z
  .array(z.object({ lotId: z.uuid(), productId: z.uuid().nullable(), quantity: z.number().min(0), unit: z.string().min(1).max(20), created: z.uuid() }))
  .max(100);
export type FillUndo = z.infer<typeof fillUndoSchema>;

export interface FillResult {
  prev: FillUndo;
  /** Arama sürerken değişen ya da biten kayıtlar: üzerine yazılmaz */
  skipped: number;
}

export async function fillLots(db: Db, householdId: string, userId: string | null, raw: FillInput): Promise<FillResult> {
  const rows = fillInputSchema.parse(raw);
  return db.transaction(async (tx) => {
    const prev: FillUndo = [];
    let skipped = 0;
    for (const r of rows) {
      const current = await getLot(tx, householdId, r.lotId);
      if (!current || current.version !== r.version || (INACTIVE_STATUSES as readonly string[]).includes(current.status)) {
        skipped++;
        continue;
      }
      const [old] = current.productId ? await tx.select().from(product).where(eq(product.id, current.productId)) : [];
      const created = await createProduct(tx, householdId, {
        catalogItemId: current.catalogItemId,
        ...r.product,
        // Elle girilmiş barkod ve valf tipi yeni üründe de kalır
        barcode: old?.barcode ?? null,
        valveType: (old?.valveType ?? null) as ProductCreateInput["valveType"],
      });
      await updateLot(tx, householdId, userId, r.lotId, { productId: created.id, quantity: r.quantity, unit: r.unit });
      prev.push({ lotId: r.lotId, productId: current.productId, quantity: current.quantity, unit: current.unit, created: created.id });
    }
    return { prev, skipped };
  });
}

export async function undoFill(db: Db, householdId: string, userId: string | null, raw: FillUndo): Promise<void> {
  const prev = fillUndoSchema.parse(raw);
  if (!prev.length) return;
  await db.transaction(async (tx) => {
    for (const p of prev) {
      const current = await getLot(tx, householdId, p.lotId);
      // Bu arada başka ürüne bağlanan kayda dokunulmaz
      if (current?.productId === p.created) await updateLot(tx, householdId, userId, p.lotId, { productId: p.productId, quantity: p.quantity, unit: p.unit });
    }
    // Hiçbir yerde kullanılmayan yeni ürün kalemin ürün listesinde kalmasın
    await tx.delete(product).where(
      and(
        eq(product.householdId, householdId),
        inArray(product.id, prev.map((p) => p.created)),
        notExists(tx.select({ id: lot.id }).from(lot).where(eq(lot.productId, product.id))),
        notExists(tx.select({ id: orderLine.id }).from(orderLine).where(eq(orderLine.productId, product.id))),
      ),
    );
  });
}
