"use server";

import { and, eq, inArray } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { type ActionResult, runAction, UserError } from "@/lib/actions/result";
import { assertMember } from "@/lib/dal";
import { todayInTz } from "@/lib/dates";
import { db } from "@/lib/db/client";
import { type ListItem, listItem } from "@/lib/db/schema";
import { optionalIsoDate } from "@/lib/schemas";
import { rememberStore } from "@/lib/services/catalog-prefs";
import { addToList, MAX_BOUGHT_ROWS, renameStore, restoreBoughtItem, storeNameSchema } from "@/lib/services/list";
import { applyListFits, type ListFitUndo } from "@/lib/services/list-fit";
import { loadHouseholdModel } from "@/lib/services/model";
import { createOrderFromList } from "@/lib/services/orders";

const itemPatch = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  quantity: z.number().positive().max(1_000_000).optional(),
  unit: z.string().trim().min(1).max(20).optional(),
  store: storeNameSchema.optional(),
  link: z
    .string()
    .trim()
    .max(500)
    .refine((s) => s === "" || /^https?:\/\//i.test(s), "Bağlantı http(s):// ile başlamalı.")
    .nullish(),
  note: z.string().trim().max(500).nullish(),
});

const settledUndoSchema = z.array(z.object({ id: z.uuid(), quantity: z.number().min(0).max(1_000_000), note: z.string().max(500).nullable() })).max(500);

async function owned(householdId: string, id: string) {
  const [row] = await db
    .select()
    .from(listItem)
    .where(and(eq(listItem.id, id), eq(listItem.householdId, householdId)));
  if (!row) throw new UserError("Liste kalemi bulunamadı.");
  return row;
}

export async function toggleListItemAction(id: string, checked: boolean): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    await owned(ctx.householdId, id);
    await db
      .update(listItem)
      .set({ checked, checkedAt: checked ? new Date() : null, checkedBy: checked ? ctx.user.id : null })
      .where(eq(listItem.id, id));
    refresh();
    return undefined;
  });
}

export async function updateListItemAction(id: string, patch: z.input<typeof itemPatch>): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    const row = await owned(ctx.householdId, id);
    const p = itemPatch.parse(patch);
    await db
      .update(listItem)
      .set({ ...p, link: p.link === "" ? null : p.link })
      .where(eq(listItem.id, id));
    // Seçilen mağaza kalemin tercihi olarak hatırlanır (sonraki eklemelerde varsayılan)
    if (p.store && row.catalogItemId && p.store !== row.store) await rememberStore(db, ctx.householdId, row.catalogItemId, p.store);
    refresh();
    return undefined;
  });
}

/** Stoğa eklenen ürün yüzünden işaretlenen ya da azalan satırları eski haline getirir (bildirimdeki "Geri al"). */
export async function undoSettledAction(items: { id: string; quantity: number; note: string | null }[]): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    const rows = settledUndoSchema.parse(items);
    await db.transaction(async (tx) => {
      for (const r of rows) {
        await tx
          .update(listItem)
          .set({ checked: false, checkedAt: null, checkedBy: null, quantity: r.quantity, note: r.note })
          .where(and(eq(listItem.id, r.id), eq(listItem.householdId, ctx.householdId)));
      }
    });
    refresh();
    return undefined;
  });
}

/** Plandan eklenmiş satırları güncel eksiğe indirir, gerekmeyenleri çıkarır. */
export async function applyListFitsAction(): Promise<ActionResult<ListFitUndo>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    const undo = await applyListFits(db, await loadHouseholdModel(db, ctx.householdId), todayInTz(ctx.household.timezone));
    refresh();
    return undo;
  });
}

export async function undoListFitsAction(undo: ListFitUndo): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    const changed = settledUndoSchema.parse(undo?.changed);
    await db.transaction(async (tx) => {
      // Satırlar `addToList` ile doğrulanır: plan ve kalem bu haneye ait olmalı
      if (undo.removed?.length) await addToList(tx, ctx.householdId, ctx.user.id, undo.removed);
      for (const { id, ...before } of changed)
        await tx
          .update(listItem)
          .set(before)
          .where(and(eq(listItem.id, id), eq(listItem.householdId, ctx.householdId), eq(listItem.checked, false)));
    });
    refresh();
    return undefined;
  });
}

/** Silinen kalemi geri eklemek için gereken alanlar ("Geri al"). */
export type DeletedListItem = Pick<ListItem, "catalogItemId" | "planId" | "title" | "quantity" | "unit" | "store" | "link" | "note"> & {
  /** Alınmış satır silindiyse: kimliği ve alındığı an (aynı yere döner) */
  bought?: { id: string; at: string } | null;
};

/** Kalemi siler; geri alma için silinen kalemin alanlarını döndürür (`restoreListItemAction`). */
export async function deleteListItemAction(id: string): Promise<ActionResult<DeletedListItem>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    const row = await owned(ctx.householdId, id);
    await db.delete(listItem).where(eq(listItem.id, id));
    refresh();
    const { catalogItemId, planId, title, quantity, unit, store, link, note } = row;
    const bought = row.checked ? { id: row.id, at: (row.checkedAt ?? row.updatedAt).toISOString() } : null;
    return { catalogItemId, planId, title, quantity, unit, store, link, note, bought };
  });
}

/**
 * Silinen kalemi geri ekler. Girdi `addToList` ile doğrulanır (plan bu haneye ait olmalı, başka hanenin kalemi
 * eklenmez); aynı kalem bu arada listeye yeniden eklendiyse miktarı büyük olan kalır.
 */
export async function restoreListItemAction(item: DeletedListItem): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    const { bought, ...rest } = item ?? ({} as DeletedListItem);
    if (bought) await restoreBoughtItem(db, ctx.householdId, ctx.user.id, rest, bought);
    else await addToList(db, ctx.householdId, ctx.user.id, [rest]);
    refresh();
    return undefined;
  });
}

/** "Alınanlar" bölümündeki satırları siler; geçmiş alışverişlere dokunmaz. */
export async function clearCheckedAction(ids: string[]): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    const rows = z.array(z.uuid()).max(MAX_BOUGHT_ROWS).parse(ids);
    if (rows.length) await db.delete(listItem).where(and(eq(listItem.householdId, ctx.householdId), eq(listItem.checked, true), inArray(listItem.id, rows)));
    refresh();
    return undefined;
  });
}

/** Bir mağaza grubunun adını değiştirir (gruptaki alınmamış tüm satırlar); kaç satırın taşındığını döndürür. */
export async function renameStoreAction(from: string, to: string): Promise<ActionResult<number>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    const source = storeNameSchema.parse(from);
    const { updated } = await renameStore(db, ctx.householdId, source, to);
    refresh();
    return updated;
  });
}

export async function addManualListItemAction(input: {
  title: string;
  quantity: number;
  unit: string;
  store: string;
  catalogItemId?: string | null;
}): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    const p = z
      .object({
        title: z.string().trim().min(1, "Ne alınacak?").max(200),
        quantity: z.number().positive().max(1_000_000),
        unit: z.string().trim().min(1).max(20),
        store: storeNameSchema,
        catalogItemId: z.string().uuid().nullish(),
      })
      .parse(input);
    await addToList(db, ctx.householdId, ctx.user.id, [
      { catalogItemId: p.catalogItemId ?? null, title: p.title, quantity: p.quantity, unit: p.unit, store: p.store },
    ]);
    refresh();
    return undefined;
  });
}

export async function createOrderFromListAction(
  itemIds: string[],
  meta: { site: string; orderNo?: string | null; orderedOn?: string | null; eta?: string | null },
): Promise<ActionResult<string>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    const m = z
      .object({
        site: z.string().trim().min(1, "Mağaza / site gerekli.").max(80),
        orderNo: z.string().trim().max(80).nullish(),
        orderedOn: optionalIsoDate,
        eta: optionalIsoDate,
      })
      .parse(meta);
    const ids = z.array(z.string().uuid()).min(1, "Kalem seçin.").max(200).parse(itemIds);
    const o = await createOrderFromList(db, ctx.householdId, ctx.user.id, ids, m);
    refresh();
    return o.id;
  });
}
