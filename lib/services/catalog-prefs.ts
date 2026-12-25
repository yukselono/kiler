/**
 * Hanenin katalog kalemi tercihleri (SPEC §5.3, §6.2): tercih edilen ürün (paket yuvarlaması ve etiket kalorisi),
 * tercih edilen mağaza, öncelik ve kontrol sıklığı. Katalogla aynı olan değerler saklanmaz (null = katalog varsayılanı).
 * Not ve saklama ipucu bu işlemlerle değişmez.
 */
import { and, eq, isNotNull, isNull, or } from "drizzle-orm";
import { z } from "zod";
import { addDays } from "@/lib/dates";
import { STORE_NAME_MAX } from "@/lib/i18n/tr";
import type { Db } from "@/lib/db/client";
import { TASK_CATEGORY } from "@/lib/catalog/buyable";
import { type CatalogItem, catalogItem, catalogPref, check, product } from "@/lib/db/schema";

export class PrefError extends Error {}

export const PRIORITIES = ["kritik", "onemli", "iyi", "doktora"] as const;

export const catalogPrefSchema = z.object({
  catalogItemId: z.uuid({ error: "Kalem bulunamadı." }),
  preferredProductId: z.uuid({ error: "Ürün bulunamadı." }).nullable(),
  preferredSource: z.string().trim().max(STORE_NAME_MAX, `Mağaza adı en çok ${STORE_NAME_MAX} karakter olabilir.`).nullable(),
  priority: z.enum(PRIORITIES, { error: "Geçersiz öncelik." }).nullable(),
  checkIntervalDays: z
    .number({ error: "Kontrol sıklığı gün olarak girilmeli." })
    .int("Kontrol sıklığı tam gün olmalı.")
    .min(1, "Kontrol sıklığı en az 1 gün olmalı.")
    .max(3650, "Kontrol sıklığı en çok 10 yıl olabilir.")
    .nullable(),
});
export type CatalogPrefInput = z.input<typeof catalogPrefSchema>;

/** Hanenin görebildiği (genel ya da haneye özel) katalog kalemi; yoksa hata. */
export async function visibleCatalogItem(db: Db, householdId: string, catalogItemId: string): Promise<CatalogItem> {
  const [item] = await db
    .select()
    .from(catalogItem)
    .where(and(eq(catalogItem.id, catalogItemId), or(isNull(catalogItem.householdId), eq(catalogItem.householdId, householdId))));
  if (!item) throw new PrefError("Kalem bulunamadı.");
  return item;
}

/** Katalogla aynıysa null (varsayılan), boşsa null. */
function diff<T>(value: T | null | undefined, catalogDefault: T | null | undefined): T | null {
  if (value === null || value === undefined || value === "") return null;
  return value === catalogDefault ? null : value;
}

export interface SavedPref {
  /** Kontrol sıklığı değiştiyse güncellenen kontrol görevi sayısı */
  checksUpdated: number;
}

/**
 * Tercihleri kaydeder (upsert). Tercih edilen ürün hanenin (ya da genel) ürünü olmalı ve aynı kaleme bağlı olmalı.
 * Kontrol sıklığı değişirse bu kalemin açık kontrol görevlerinin sıklığı ve bir sonraki tarihi de güncellenir.
 */
export async function saveCatalogPref(db: Db, householdId: string, raw: CatalogPrefInput): Promise<SavedPref> {
  const input = catalogPrefSchema.parse(raw);
  const item = await visibleCatalogItem(db, householdId, input.catalogItemId);
  if (input.preferredProductId) {
    const [p] = await db
      .select({ id: product.id })
      .from(product)
      .where(
        and(
          eq(product.id, input.preferredProductId),
          eq(product.catalogItemId, item.id),
          or(isNull(product.householdId), eq(product.householdId, householdId)),
        ),
      );
    if (!p) throw new PrefError("Seçilen ürün bu kaleme ait değil.");
  }
  const values = {
    preferredProductId: input.preferredProductId,
    preferredSource: diff(input.preferredSource, item.preferredSource),
    priority: diff(input.priority, item.defaultPriority),
    checkIntervalDays: diff(input.checkIntervalDays, item.checkIntervalDays),
  };
  const [before] = await db
    .select({ checkIntervalDays: catalogPref.checkIntervalDays })
    .from(catalogPref)
    .where(and(eq(catalogPref.householdId, householdId), eq(catalogPref.catalogItemId, item.id)));
  await db
    .insert(catalogPref)
    .values({ householdId, catalogItemId: item.id, ...values })
    .onConflictDoUpdate({ target: [catalogPref.householdId, catalogPref.catalogItemId], set: { ...values, updatedAt: new Date() } });

  const oldInterval = before?.checkIntervalDays ?? item.checkIntervalDays;
  const newInterval = values.checkIntervalDays ?? item.checkIntervalDays;
  let checksUpdated = 0;
  if (newInterval && newInterval !== oldInterval) checksUpdated = await applyCheckInterval(db, householdId, item.id, newInterval);
  return { checksUpdated };
}

/** Kalemin kontrol görevlerine yeni sıklığı uygular: sonraki tarih = son yapılış + sıklık. */
async function applyCheckInterval(db: Db, householdId: string, catalogItemId: string, intervalDays: number): Promise<number> {
  const rows = await db
    .select({ id: check.id, lastDoneOn: check.lastDoneOn, nextDueOn: check.nextDueOn })
    .from(check)
    .where(and(eq(check.householdId, householdId), eq(check.catalogItemId, catalogItemId), isNotNull(check.intervalDays)));
  for (const c of rows) {
    await db
      .update(check)
      .set({ intervalDays, nextDueOn: c.lastDoneOn ? addDays(c.lastDoneOn, intervalDays) : c.nextDueOn })
      .where(eq(check.id, c.id));
  }
  return rows.length;
}

/** Plandaki görevi yapıldı işaretler ya da işareti kaldırır (SPEC §5.3). `doneOn`: yapıldığı gün, null: yapılmadı. */
export async function setTaskDone(db: Db, householdId: string, catalogItemId: string, doneOn: string | null): Promise<void> {
  const item = await visibleCatalogItem(db, householdId, catalogItemId);
  if (item.category !== TASK_CATEGORY) throw new PrefError("Bu kalem bir görev değil.");
  await db
    .insert(catalogPref)
    .values({ householdId, catalogItemId: item.id, doneOn })
    .onConflictDoUpdate({ target: [catalogPref.householdId, catalogPref.catalogItemId], set: { doneOn, updatedAt: new Date() } });
}

/**
 * Alışveriş listesinde seçilen mağazayı kalemin tercihi olarak hatırlar (SPEC §5.6). Katalogdaki mağazayla aynıysa
 * tercih temizlenir. Diğer tercih alanlarına dokunmaz.
 */
export async function rememberStore(db: Db, householdId: string, catalogItemId: string, store: string | null): Promise<void> {
  const item = await visibleCatalogItem(db, householdId, catalogItemId);
  const preferredSource = diff(store?.trim() || null, item.preferredSource);
  await db
    .insert(catalogPref)
    .values({ householdId, catalogItemId: item.id, preferredSource })
    .onConflictDoUpdate({ target: [catalogPref.householdId, catalogPref.catalogItemId], set: { preferredSource, updatedAt: new Date() } });
}

