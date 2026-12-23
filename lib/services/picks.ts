/** Ürün önerilerini alışveriş listesine yazma (SPEC §5.3, §5.6). */
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/lib/db/client";
import { catalogItem, catalogPref, type ListItem, listItem, plan, product } from "@/lib/db/schema";
import { formatNumber } from "@/lib/i18n/tr";
import { FOOD_PICKS, pickByTitle } from "@/lib/plan/picks";

export class PickError extends Error {}

export const picksSchema = z
  .array(z.object({ title: z.string().max(200), count: z.number().int().min(1, "En az 1 adet seçin.").max(999, "En fazla 999 adet seçilebilir.") }))
  .min(1, "En az bir ürün seçin.")
  .max(20);

/** Listeye yazılan önerilerin geri alınması için önceki hal */
export interface PickUndo {
  addedIds: string[];
  /** Miktarı değişen öneri satırları */
  changed: { id: string; quantity: number; note: string | null }[];
  /** Yerine öneri geçen satırlar */
  removed: Pick<ListItem, "title" | "quantity" | "unit" | "store" | "link" | "note">[];
}

/**
 * Seçilen ürünleri kalemin satırları olarak listeye yazar. Kalemin genel satırı ("Hazır yemek konservesi, 44 paket") aynı
 * eksiği iki kez aldırmasın diye çıkar; listede duran öneri satırları seçilen adede gelir, seçilmeyenler çıkar.
 */
export async function setPicks(db: Db, householdId: string, userId: string | null, planId: string, itemId: string, raw: z.input<typeof picksSchema>): Promise<PickUndo> {
  const picks = picksSchema.parse(raw);
  return db.transaction(async (tx) => {
    const [own] = await tx.select({ id: plan.id }).from(plan).where(and(eq(plan.id, planId), eq(plan.householdId, householdId)));
    if (!own) throw new PickError("Plan bulunamadı.");
    const [c] = await tx
      .select({ item: catalogItem, source: catalogPref.preferredSource })
      .from(catalogItem)
      .leftJoin(catalogPref, and(eq(catalogPref.catalogItemId, catalogItem.id), eq(catalogPref.householdId, householdId)))
      .where(eq(catalogItem.id, itemId));
    const options = c && !c.item.householdId ? (FOOD_PICKS[c.item.slug] ?? []) : [];
    const wanted = new Map(
      picks.map((p) => {
        const option = options.find((o) => o.title === p.title);
        if (!option) throw new PickError("Ürün önerisi bulunamadı.");
        return [p.title, { quantity: p.count, note: `≈ ${formatNumber(p.count * option.kcal, 0)} kcal` }] as const;
      }),
    );
    const open = await tx
      .select()
      .from(listItem)
      .where(and(eq(listItem.householdId, householdId), eq(listItem.checked, false), eq(listItem.catalogItemId, itemId)))
      .for("update");

    const undo: PickUndo = { addedIds: [], changed: [], removed: [] };
    const drop: string[] = [];
    for (const row of open) {
      const w = wanted.get(row.title);
      if (w) {
        wanted.delete(row.title);
        if (w.quantity === row.quantity) continue;
        undo.changed.push({ id: row.id, quantity: row.quantity, note: row.note });
        await tx.update(listItem).set(w).where(eq(listItem.id, row.id));
      } else if (row.title === c!.item.name || pickByTitle(row.title)) {
        drop.push(row.id);
        undo.removed.push({ title: row.title, quantity: row.quantity, unit: row.unit, store: row.store, link: row.link, note: row.note });
      }
    }
    if (drop.length) await tx.delete(listItem).where(inArray(listItem.id, drop));
    if (wanted.size) {
      const store = c!.source ?? c!.item.preferredSource ?? "Diğer";
      const rows = await tx
        .insert(listItem)
        .values([...wanted].map(([title, w]) => ({ householdId, catalogItemId: itemId, planId, title, unit: "adet", store, createdBy: userId, ...w })))
        .returning({ id: listItem.id });
      undo.addedIds = rows.map((r) => r.id);
    }
    return undo;
  });
}

const text = z.string().max(500).nullable();
export const pickUndoSchema = z.object({
  addedIds: z.array(z.uuid()).max(20),
  changed: z.array(z.object({ id: z.uuid(), quantity: z.number().positive().max(1_000_000), note: text })).max(50),
  removed: z
    .array(
      z.object({
        title: z.string().min(1).max(200),
        quantity: z.number().positive().max(1_000_000),
        unit: z.string().min(1).max(20),
        store: z.string().min(1).max(60),
        link: text.refine((l) => !l || /^https?:\/\//i.test(l)),
        note: text,
      }),
    )
    .max(50),
});

/** `setPicks` öncesine döner. Bu arada alınmış satırlara dokunmaz. */
export async function undoPicks(db: Db, householdId: string, userId: string | null, planId: string, itemId: string, raw: PickUndo): Promise<void> {
  const u = pickUndoSchema.parse(raw);
  await db.transaction(async (tx) => {
    const [own] = await tx.select({ id: plan.id }).from(plan).where(and(eq(plan.id, planId), eq(plan.householdId, householdId)));
    const [item] = await tx.select().from(catalogItem).where(eq(catalogItem.id, itemId));
    if (!own || !item || item.householdId) throw new PickError("Plan bulunamadı.");
    const mine = and(eq(listItem.householdId, householdId), eq(listItem.catalogItemId, itemId), eq(listItem.checked, false));
    if (u.addedIds.length) await tx.delete(listItem).where(and(mine, inArray(listItem.id, u.addedIds)));
    for (const { id, ...before } of u.changed) await tx.update(listItem).set(before).where(and(mine, eq(listItem.id, id)));
    if (u.removed.length) await tx.insert(listItem).values(u.removed.map((r) => ({ ...r, householdId, catalogItemId: itemId, planId, createdBy: userId })));
  });
}

/**
 * Öneri satırından stoğa giren lotun ürünü: adı ve paket kalorisiyle bir kez açılır, sonra yeniden kullanılır. Böylece
 * plan, kategori tahmini yerine bu ürünün kalorisini sayar. Öneri satırı değilse null.
 */
export async function productForPick(db: Db, householdId: string, itemId: string, title: string): Promise<string | null> {
  const [item] = await db.select().from(catalogItem).where(eq(catalogItem.id, itemId));
  const option = item && !item.householdId ? (FOOD_PICKS[item.slug] ?? []).find((o) => o.title === title) : undefined;
  if (!option) return null;
  const [known] = await db
    .select({ id: product.id })
    .from(product)
    .where(and(eq(product.householdId, householdId), eq(product.catalogItemId, itemId), eq(product.name, title)))
    .limit(1);
  if (known) return known.id;
  const [p] = await db
    .insert(product)
    .values({ householdId, catalogItemId: itemId, name: title, packSize: option.size, packUnit: option.unit, kcalPerPack: option.kcal, source: "manual" })
    .returning({ id: product.id });
  return p.id;
}
