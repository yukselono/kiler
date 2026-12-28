/**
 * Senkron günlüğü: sunucunun reddettiği ya da başka biriyle çakışan her değişiklik cihazda kalıcı olarak
 * kaydedilir (bildirimler birkaç saniyede kaybolur; tur bodrumda yapılınca kullanıcı sonradan bakabilsin).
 *
 * Senkron motoru (lib/offline/sync.ts) olayı yaymadan hemen önce yazar; arayüz: components/tur/sync-log.tsx.
 * Son `SYNC_LOG_LIMIT` kayıt tutulur. Çıkışta / hesap değişince silinir (lib/offline/db.ts).
 */
import { productTitle } from "@/lib/inventory/title";
import { conflictDetail, conflictFieldsText } from "@/lib/sync/labels";
import type { SyncMutation } from "@/lib/sync/protocol";
import type { KilerOfflineDb, SyncLogEntry } from "./db";
import { lotTitle } from "./view";

export const SYNC_LOG_LIMIT = 100;

export interface SyncIssue {
  kind: SyncLogEntry["kind"];
  mutationId: string | null;
  lotId: string | null;
  mutation?: SyncMutation;
  /** Reddedilenlerde sunucunun Türkçe iletisi */
  error?: string;
  /** Çakışmalarda başkasının da değiştirdiği alanlar */
  fields?: readonly string[];
}

/** Yapılmak istenen değişikliğin kısa Türkçe adı: "yeni kayıt", "miktar ve tarih değişikliği", "tüketim"… */
export function describeChange(m: SyncMutation | undefined, fields?: readonly string[]): string {
  if (!m) return fields?.length ? `${conflictFieldsText(fields)} değişikliği` : "değişiklik";
  if (m.entity === "product") return "yeni ürün";
  if (m.op === "create") return "yeni kayıt";
  if (m.action === "consume") return "tüketim";
  if (m.action === "move") return "konum değişikliği";
  const keys = Object.keys(m.patch);
  if (keys.length === 0) return "doğrulama";
  return `${conflictFieldsText(keys)} değişikliği`;
}

/**
 * Etkilenen kaydın adı. Cihazdaki lot silinmiş olabilir (reddedilen "oluştur" kaydının iyimser kopyası
 * kaldırılır); o zaman mutasyondaki kalem/ürün kimliğinden bulunur.
 */
export async function describeTarget(db: KilerOfflineDb, lotId: string | null, mutation?: SyncMutation): Promise<string> {
  if (mutation?.entity === "product") {
    return productTitle(mutation.patch) || "Ürün";
  }
  const lot = lotId ? await db.lots.get(lotId) : undefined;
  const created = mutation?.entity === "lot" && mutation.op === "create" ? mutation.patch : undefined;
  const catalogItemId = lot?.catalogItemId ?? created?.catalogItemId ?? null;
  const productId = lot?.productId ?? created?.productId ?? null;
  const [item, product] = await Promise.all([
    catalogItemId ? db.catalog.get(catalogItemId) : undefined,
    productId ? db.products.get(productId) : undefined,
  ]);
  if (!item && !product) return lotId ? "Bir lot" : "Bir kayıt";
  return lotTitle(item ?? null, product ?? null);
}

/** Sorunları günlüğe yazar ve en eski kayıtları sınırın altına indirir. */
export async function recordSyncIssues(db: KilerOfflineDb, householdId: string, issues: readonly SyncIssue[], at: Date = new Date()): Promise<void> {
  if (issues.length === 0) return;
  const when = at.toISOString();
  const entries: SyncLogEntry[] = [];
  for (const i of issues) {
    entries.push({
      at: when,
      householdId,
      kind: i.kind,
      title: await describeTarget(db, i.lotId, i.mutation),
      change: describeChange(i.mutation, i.fields),
      message: i.kind === "conflict" ? conflictDetail(i.fields ?? []) : (i.error ?? "Değişiklik uygulanamadı."),
      mutationId: i.mutationId,
      lotId: i.lotId,
    });
  }
  await db.transaction("rw", db.syncLog, async () => {
    await db.syncLog.bulkAdd(entries);
    const extra = (await db.syncLog.count()) - SYNC_LOG_LIMIT;
    if (extra > 0) await db.syncLog.bulkDelete(await db.syncLog.orderBy("id").limit(extra).primaryKeys());
  });
}

/** Günlük en yeni kayıt başta. */
export async function readSyncLog(db: KilerOfflineDb): Promise<SyncLogEntry[]> {
  return db.syncLog.orderBy("id").reverse().toArray();
}

export async function clearSyncLog(db: KilerOfflineDb): Promise<void> {
  await db.syncLog.clear();
}
