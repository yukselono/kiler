/**
 * Alışveriş listesi (SPEC §5.6): eksikler listeye eklenir, mağazaya göre gruplanır,
 * "alındı" işaretlenince isteğe bağlı lot oluşturulur.
 */
import { and, asc, eq, inArray, isNull, notInArray, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/lib/db/client";
import { PICK_TITLES, pickByTitle } from "@/lib/plan/picks";
import { type CatalogItem, catalogItem, catalogPref, type ListItem, listItem, type Lot, lot, plan, product } from "@/lib/db/schema";
import { STORE_NAME_MAX } from "@/lib/i18n/tr";
import { listTitleMatches, noteForQuantity, remainingAfter, type SettledListItem } from "@/lib/list-settle";
import { isHttpUrl } from "@/lib/security/url";
import { rememberStore } from "@/lib/services/catalog-prefs";

/** Mağaza / temin yeri adı: serbest metin ("Migros", "semt pazarı", "Koçtaş"…). */
export const storeNameSchema = z
  .string()
  .trim()
  .min(1, "Nereden alınacağını yazın.")
  .max(STORE_NAME_MAX, `Mağaza adı en çok ${STORE_NAME_MAX} karakter olabilir.`);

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

/* ------------------------------------------------------------------ */
/* Doğrulama                                                           */
/* ------------------------------------------------------------------ */

/** Tek seferde listeye eklenebilecek en fazla kalem. */
export const MAX_LIST_ADD = 500;

/** Mağaza bağlantısı: boş → null; en çok 500 karakter, yalnızca http(s). */
export const listLinkSchema = z
  .string()
  .trim()
  .max(500, "Bağlantı en fazla 500 karakter olabilir.")
  .refine((s) => s === "" || isHttpUrl(s), "Bağlantı http:// ya da https:// ile başlayan geçerli bir adres olmalı.")
  .transform((s) => s || null)
  .nullish();

/** `addToList` girdisi. zod 4'te z.number() NaN ve sonsuzu kabul etmez. */
export const listAddInputSchema = z.object({
  catalogItemId: z
    .uuid("Kalem bulunamadı.")
    .nullish()
    .transform((v) => v ?? null),
  planId: z.uuid("Plan bulunamadı.").nullish(),
  title: z
    .string()
    .trim()
    .max(200, "Ad en fazla 200 karakter olabilir.")
    .optional()
    .transform((s) => s || undefined),
  quantity: z.number("Miktar sayı olmalı.").min(0, "Miktar negatif olamaz.").max(1_000_000, "Miktar çok büyük."),
  unit: z.string().trim().min(1, "Birim gerekli.").max(20, "Birim en fazla 20 karakter olabilir."),
  store: z
    .string()
    .trim()
    .max(STORE_NAME_MAX, `Mağaza adı en çok ${STORE_NAME_MAX} karakter olabilir.`)
    .nullish()
    .transform((s) => s || null),
  link: listLinkSchema,
  note: z.string().trim().max(500, "Not en fazla 500 karakter olabilir.").nullish(),
});

export const listAddItemsSchema = z.array(listAddInputSchema).max(MAX_LIST_ADD, `Tek seferde en fazla ${MAX_LIST_ADD} kalem eklenebilir.`);

const boughtRefSchema = z.object({ id: z.uuid(), at: z.iso.datetime() });

/** Silinen "alındı" satırını aynı kimlik ve tarihle geri koyar (stoğa girdiyse bağı da döner). Kalem ve plan bu haneye görünür olmalı. */
export async function restoreBoughtItem(db: Db, householdId: string, userId: string | null, raw: ListAddInput, rawBought: { id: string; at: string }): Promise<void> {
  const i = listAddInputSchema.parse(raw);
  const bought = boughtRefSchema.parse(rawBought);
  if (i.planId) {
    const [own] = await db.select({ id: plan.id }).from(plan).where(and(eq(plan.id, i.planId), eq(plan.householdId, householdId)));
    if (!own) throw new Error("Plan bulunamadı.");
  }
  let title = i.title ?? "";
  if (i.catalogItemId) {
    const [item] = await db.select().from(catalogItem).where(eq(catalogItem.id, i.catalogItemId));
    if (!item || (item.householdId && item.householdId !== householdId)) throw new Error("Kalem bulunamadı.");
    title ||= item.name;
  }
  if (!title) throw new Error("Kalem adı boş olamaz.");
  await db
    .insert(listItem)
    .values({
      id: bought.id,
      householdId,
      catalogItemId: i.catalogItemId ?? null,
      planId: i.planId ?? null,
      title,
      quantity: i.quantity,
      unit: i.unit ?? "adet",
      store: i.store ?? "Diğer",
      link: i.link ?? null,
      note: i.note ?? null,
      checked: true,
      checkedAt: new Date(bought.at),
      checkedBy: userId,
      createdBy: userId,
    })
    .onConflictDoNothing();
}

/* ------------------------------------------------------------------ */
/* Listeye ekleme                                                      */
/* ------------------------------------------------------------------ */

/**
 * Eksikleri listeye ekler. Aynı kalem listede (işaretsiz) zaten varsa miktarı büyük olanla günceller.
 * Girdi doğrulanır (geçersizse ZodError); plan kimlikleri bu haneye ait olmalı (değilse hata, hiçbir şey yazılmaz).
 */
export async function addToList(db: Db, householdId: string, userId: string | null, rawItems: ListAddInput[]) {
  const items = listAddItemsSchema.parse(rawItems);
  if (!items.length) return { added: 0, updated: 0 };
  const planIds = [...new Set(items.map((i) => i.planId).filter((x): x is string => !!x))];
  if (planIds.length) {
    const owned = await db
      .select({ id: plan.id })
      .from(plan)
      .where(and(eq(plan.householdId, householdId), inArray(plan.id, planIds)));
    if (owned.length !== planIds.length) throw new Error("Plan bulunamadı.");
  }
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
  // Ürün önerisinden gelen satırlar (SPEC §5.3) kalemin genel satırı değildir: birbirlerinin miktarını değiştirmezler
  const existingByItem = new Map(existing.filter((e) => !pickByTitle(e.title)).map((e) => [e.catalogItemId, e]));
  const existingPicks = existing.filter((e) => pickByTitle(e.title));

  let added = 0;
  let updated = 0;
  for (const i of items) {
    const c = i.catalogItemId ? byId.get(i.catalogItemId) : undefined;
    if (i.catalogItemId && c && c.item.householdId && c.item.householdId !== householdId) continue;
    const picks = existingPicks.filter((e) => e.catalogItemId === i.catalogItemId);
    const isPick = !!i.title && !!pickByTitle(i.title);
    const prev = isPick ? picks.find((e) => e.title === i.title) : i.catalogItemId ? existingByItem.get(i.catalogItemId) : undefined;
    // Kalemin eksiği için ürünler zaten seçilmiş: genel satır aynı eksiği ikinci kez aldırır
    if (!prev && !i.title && picks.length) continue;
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

/**
 * Stoğa yeni giren lotu alınacaklardan düşer: aynı katalog kaleminin satırı ya da elle yazılmış ve adı bu ürünü anlatan
 * satır "alındı" olur; eklenen miktar listedekinden azsa satır kalan miktarla açık kalır. Değişen satırları döndürür
 * (bildirim ve "Geri al" için). Lotla aynı işlemde (transaction), yalnızca yeni oluşan lot için bir kez çağrılmalıdır.
 */
export async function settleListForLot(
  db: Db,
  householdId: string,
  userId: string | null,
  l: Pick<Lot, "catalogItemId" | "productId" | "quantity" | "unit">,
): Promise<SettledListItem[]> {
  if (!(l.quantity > 0)) return [];
  const open = await db
    .select()
    .from(listItem)
    .where(
      and(
        eq(listItem.householdId, householdId),
        eq(listItem.checked, false),
        or(eq(listItem.catalogItemId, l.catalogItemId), isNull(listItem.catalogItemId)),
      ),
    )
    .orderBy(asc(listItem.createdAt))
    .for("update");
  if (!open.length) return [];
  const [item] = await db.select().from(catalogItem).where(eq(catalogItem.id, l.catalogItemId));
  if (!item) return [];
  const [p] = l.productId ? await db.select().from(product).where(eq(product.id, l.productId)) : [];
  const stocked = { name: p?.name ?? null, brand: p?.brand ?? null, itemName: item.name };

  const settled: SettledListItem[] = [];
  for (const row of open) {
    if ((!row.catalogItemId || pickByTitle(row.title)) && !listTitleMatches(row.title, stocked)) continue;
    const remaining = remainingAfter(row, { quantity: l.quantity, unit: l.unit, product: p ?? null, item });
    const done = remaining <= 0;
    if (!done && remaining >= row.quantity) continue; // bir paketin küçük bir parçası: satır değişmez
    await db
      .update(listItem)
      .set(
        done
          ? { checked: true, checkedAt: new Date(), checkedBy: userId }
          : { quantity: remaining, note: noteForQuantity(row.note, row.quantity, remaining) },
      )
      .where(eq(listItem.id, row.id));
    settled.push({ id: row.id, title: row.title, done, remaining, unit: row.unit, before: { quantity: row.quantity, note: row.note } });
  }
  return settled;
}

/**
 * Elle yazılmış ve alınmış satırı, stoğa geçirilirken seçilen katalog kalemine bağlar: satır bundan sonra "Stokta"
 * sayılır ve geçmişe geçer. Kaleme zaten bağlı ya da işareti kaldırılmış satır değişmez.
 */
export async function linkBoughtItem(db: Db, householdId: string, listItemId: string, catalogItemId: string): Promise<void> {
  await db
    .update(listItem)
    .set({ catalogItemId })
    .where(and(eq(listItem.id, listItemId), eq(listItem.householdId, householdId), eq(listItem.checked, true), isNull(listItem.catalogItemId)));
}

export async function listItemTitle(db: Db, householdId: string, listItemId: string): Promise<string | null> {
  const [row] = await db
    .select({ title: listItem.title })
    .from(listItem)
    .where(and(eq(listItem.id, listItemId), eq(listItem.householdId, householdId)));
  return row?.title ?? null;
}

/** Geçmişte gösterilen en fazla alınmış kalem. */
export const MAX_BOUGHT_ROWS = 200;

/** Liste sayfasının satırları: alınacakların hepsi ve son alınanlar (en yeni önce). */
export async function listPageRows(db: Db, householdId: string) {
  const select = (checked: boolean) =>
    db
      .select({
        li: listItem,
        // Plandaki öncelik (senaryo ve hane tercihi uygulanmış): önce satırın planı, yoksa ana plan; plan hedefi yoksa
        // hanenin öncelik tercihi, o da yoksa katalog varsayılanı.
        priority: sql<CatalogItem["defaultPriority"] | null>`coalesce(
          (select t.priority from target t join plan p on p.id = t.plan_id
            where p.household_id = ${listItem.householdId} and t.catalog_item_id = ${listItem.catalogItemId}
            order by (t.plan_id = ${listItem.planId}) is true desc, p.evacuation, p.active desc, p.sort
            limit 1),
          ${catalogPref.priority}, ${catalogItem.defaultPriority})`,
        // Alındıktan sonra aynı kalemden lot eklendiyse satır stoğa girmiştir ("Stoğa ekle" yeniden önerilmez)
        stocked: sql<boolean>`${listItem.checked} and exists (
          select 1 from ${lot}
          where ${lot.householdId} = ${listItem.householdId} and ${lot.catalogItemId} = ${listItem.catalogItemId}
            and ${lot.createdAt} >= ${listItem.checkedAt} - interval '1 minute'
            and (${notInArray(listItem.title, [...PICK_TITLES])}
              or exists (select 1 from ${product} where ${product.id} = ${lot.productId} and ${product.name} = ${listItem.title}))
        )`,
      })
      .from(listItem)
      .leftJoin(catalogItem, eq(catalogItem.id, listItem.catalogItemId))
      .leftJoin(catalogPref, and(eq(catalogPref.catalogItemId, listItem.catalogItemId), eq(catalogPref.householdId, householdId)))
      .where(and(eq(listItem.householdId, householdId), eq(listItem.checked, checked)));
  const [open, bought] = await Promise.all([
    select(false),
    select(true)
      .orderBy(sql`${listItem.checkedAt} desc nulls last`, asc(listItem.title))
      .limit(MAX_BOUGHT_ROWS),
  ]);
  return { open, bought };
}

export async function listItems(db: Db, householdId: string, opts: { includeChecked?: boolean } = {}) {
  return db
    .select()
    .from(listItem)
    .where(and(eq(listItem.householdId, householdId), opts.includeChecked ? undefined : eq(listItem.checked, false)))
    .orderBy(asc(listItem.store), asc(listItem.checked), asc(listItem.createdAt));
}

/**
 * Listedeki bir mağaza grubunu yeniden adlandırır: alınmamış satırların mağazası değişir ve katalog kalemleri için yeni
 * ad tercih olarak hatırlanır (sonraki eklemeler aynı gruba düşer). Alınmış satırlar olduğu gibi kalır. Yeni ad
 * mevcut bir grubunkiyle aynıysa iki grup birleşir.
 */
export async function renameStore(db: Db, householdId: string, from: string, to: string): Promise<{ updated: number }> {
  const target = storeNameSchema.parse(to);
  if (target === from) return { updated: 0 };
  return db.transaction(async (tx) => {
    const rows = await tx
      .update(listItem)
      .set({ store: target, updatedAt: new Date() })
      .where(and(eq(listItem.householdId, householdId), eq(listItem.store, from), eq(listItem.checked, false)))
      .returning({ catalogItemId: listItem.catalogItemId });
    const catalogIds = new Set(rows.flatMap((r) => (r.catalogItemId ? [r.catalogItemId] : [])));
    for (const id of catalogIds) await rememberStore(tx, householdId, id, target);
    return { updated: rows.length };
  });
}

export function groupByStore(items: ListItem[]) {
  const groups = new Map<string, ListItem[]>();
  for (const i of items) groups.set(i.store, [...(groups.get(i.store) ?? []), i]);
  return [...groups.entries()].sort((a, b) => (a[0] === "Diğer" ? 1 : b[0] === "Diğer" ? -1 : a[0].localeCompare(b[0], "tr")));
}
