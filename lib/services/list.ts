/**
 * Alışveriş listesi (SPEC §5.6): eksikler listeye eklenir, mağazaya göre gruplanır,
 * "alındı" işaretlenince isteğe bağlı lot oluşturulur.
 */
import { and, asc, eq, inArray } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { catalogItem, catalogPref, type ListItem, listItem } from "@/lib/db/schema";

export interface ListAddInput {
  catalogItemId: string | null;
  planId?: string | null;
  title?: string;
  quantity: number;
  unit: string;
  store?: string | null;
  link?: string | null;
  note?: string | null;
}

/** Eksikleri listeye ekler. Aynı kalem listede (işaretsiz) zaten varsa miktarı büyük olanla günceller. */
export async function addToList(db: Db, householdId: string, userId: string | null, items: ListAddInput[]) {
  if (!items.length) return { added: 0, updated: 0 };
  const ids = items.map((i) => i.catalogItemId).filter((x): x is string => !!x);
  const catalog = ids.length
    ? await db
        .select({ item: catalogItem, pref: catalogPref })
        .from(catalogItem)
        .leftJoin(catalogPref, and(eq(catalogPref.catalogItemId, catalogItem.id), eq(catalogPref.householdId, householdId)))
        .where(inArray(catalogItem.id, ids))
    : [];
  const byId = new Map(catalog.map((c) => [c.item.id, c]));
  const existing = ids.length
    ? await db
        .select()
        .from(listItem)
        .where(and(eq(listItem.householdId, householdId), eq(listItem.checked, false), inArray(listItem.catalogItemId, ids)))
    : [];
  const existingByItem = new Map(existing.map((e) => [e.catalogItemId, e]));

  let added = 0;
  let updated = 0;
  for (const i of items) {
    const c = i.catalogItemId ? byId.get(i.catalogItemId) : undefined;
    if (i.catalogItemId && c && c.item.householdId && c.item.householdId !== householdId) continue;
    const prev = i.catalogItemId ? existingByItem.get(i.catalogItemId) : undefined;
    const quantity = Math.max(0, Math.round(i.quantity * 1000) / 1000);
    if (prev) {
      if (quantity > prev.quantity || prev.unit !== i.unit) {
        await db
          .update(listItem)
          .set({ quantity, unit: i.unit, ...(i.note !== undefined ? { note: i.note } : {}) })
          .where(eq(listItem.id, prev.id));
        updated++;
      }
      continue;
    }
    await db.insert(listItem).values({
      householdId,
      catalogItemId: i.catalogItemId,
      planId: i.planId ?? null,
      title: i.title ?? c?.item.name ?? "Ürün",
      quantity,
      unit: i.unit,
      store: i.store ?? c?.pref?.preferredSource ?? c?.item.preferredSource ?? "Diğer",
      link: i.link ?? null,
      note: i.note ?? null,
      createdBy: userId,
    });
    added++;
  }
  return { added, updated };
}

export async function listItems(db: Db, householdId: string, opts: { includeChecked?: boolean } = {}) {
  return db
    .select()
    .from(listItem)
    .where(and(eq(listItem.householdId, householdId), opts.includeChecked ? undefined : eq(listItem.checked, false)))
    .orderBy(asc(listItem.store), asc(listItem.checked), asc(listItem.createdAt));
}

export function groupByStore(items: ListItem[]) {
  const groups = new Map<string, ListItem[]>();
  for (const i of items) groups.set(i.store, [...(groups.get(i.store) ?? []), i]);
  return [...groups.entries()].sort((a, b) => (a[0] === "Diğer" ? 1 : b[0] === "Diğer" ? -1 : a[0].localeCompare(b[0], "tr")));
}
