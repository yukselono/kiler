/**
 * Cihazdaki çevrimdışı depo (IndexedDB / Dexie) — SPEC §5.5 "Hanenin tüm verisi cihazda tutulur".
 *
 * Tablolar:
 *   lots, locations, catalog, products — hanenin sunucudan çekilen görüntüsü (+ iyimser yerel değişiklikler)
 *   queue  — gönderilmeyi bekleyen mutasyonlar (sıra: `seq`)
 *   meta   — hangi hane/kullanıcıya ait olduğu, senkron imleci (`cursor` = son `serverTime`)
 *   tour   — sürmekte olan turun özeti (yeniden yüklemede de kaybolmaz)
 *   outage — sürmekte olan kesinti oturumu (türler, işaretlenen maddeler)          [sürüm 2]
 *   kit    — kesinti kiti: günlük ihtiyaçlar, kişi başı pay, motor kalemleri         [sürüm 2]
 *   familyCard — aile acil durum kartının son görülen kopyası                       [sürüm 2]
 *
 * Hane (ya da kullanıcı) değişince görüntü tabloları temizlenir (`prepareOfflineStore`). Başka haneye
 * ait bekleyen kayıtlar kuyrukta kalır ve kendi hanelerine gönderilir; farklı bir hesap açılırsa
 * kuyruk da silinir (başkasının değişiklikleri o hesap adına gönderilmesin).
 */
import Dexie, { type DexieOptions, type EntityTable } from "dexie";
import type { FamilyCardData } from "@/lib/family-card/types";
import type { OutageKit, OutageSession } from "@/lib/outage/types";
import type { SyncCatalogItem, SyncLocation, SyncLot, SyncMutation, SyncProduct } from "@/lib/sync/protocol";

export type OfflineLot = SyncLot;
export type OfflineLocation = SyncLocation;
export type OfflineCatalogItem = SyncCatalogItem;
export type OfflineProduct = SyncProduct;

export interface QueuedMutation {
  /** Otomatik artan sıra numarası: gönderim sırası */
  seq?: number;
  /** Mutasyon kimliği (= mutation.id) */
  id: string;
  householdId: string;
  userId: string;
  /** Hızlı arama için (ürün mutasyonlarında null) */
  lotId: string | null;
  mutation: SyncMutation;
  createdAt: string;
  /** 1: gönderilmekte olan bir istekte (bu kayda birleştirme yapılmaz) */
  sending: 0 | 1;
  attempts: number;
  lastError: string | null;
}

export interface SyncMeta {
  key: "state";
  householdId: string | null;
  userId: string | null;
  /** Son başarılı çekmenin sunucu zamanı; sonraki istekte `since` olarak gider */
  cursor: string | null;
  lastSyncAt: string | null;
  lastFullSyncAt: string | null;
  lastError: string | null;
}

export interface TourState {
  id: "current";
  householdId: string;
  startedAt: string;
  endedAt: string | null;
  /** Ziyaret sırasıyla konumlar */
  visitedLocationIds: string[];
  /** Turda üzerinde işlem yapılan (doğrulanan) lotlar */
  verifiedLotIds: string[];
  /** Turda tarihi girilen lotlar */
  datedLotIds: string[];
  /** Turda eklenen lotlar */
  addedLotIds: string[];
}

/** Aile kartının cihazdaki kopyası (çevrimdışı görüntüleme ve kesinti listesi için). */
export interface CachedFamilyCard {
  householdId: string;
  householdName: string;
  card: FamilyCardData;
  /** Sunucudan alındığı an (ISO) */
  cachedAt: string;
}

export const OFFLINE_DB_NAME = "kiler-offline";

export class KilerOfflineDb extends Dexie {
  declare lots: EntityTable<OfflineLot, "id">;
  declare locations: EntityTable<OfflineLocation, "id">;
  declare catalog: EntityTable<OfflineCatalogItem, "id">;
  declare products: EntityTable<OfflineProduct, "id">;
  declare queue: EntityTable<QueuedMutation, "seq">;
  declare meta: EntityTable<SyncMeta, "key">;
  declare tour: EntityTable<TourState, "id">;
  declare outage: EntityTable<OutageSession, "id">;
  declare kit: EntityTable<OutageKit, "householdId">;
  declare familyCard: EntityTable<CachedFamilyCard, "householdId">;

  constructor(name: string = OFFLINE_DB_NAME, options?: DexieOptions) {
    super(name, options);
    this.version(1).stores({
      lots: "id, locationId, catalogItemId, productId, status",
      locations: "id, qrToken, sort",
      catalog: "id, slug, category",
      products: "id, barcode, catalogItemId",
      queue: "++seq, &id, householdId, lotId",
      meta: "key",
      tour: "id",
    });
    // Sürüm 2: kesinti modu ve aile kartı (yalnızca yeni tablolar; eski tablolar aynen kalır)
    this.version(2).stores({
      outage: "id",
      kit: "householdId",
      familyCard: "householdId",
    });
  }

  /** Hanenin görüntüsünü tutan tablolar (kuyruk ve meta hariç). */
  get snapshotTables() {
    return [this.lots, this.locations, this.catalog, this.products, this.tour, this.outage, this.kit, this.familyCard];
  }
}

let instance: KilerOfflineDb | null = null;

/** Uygulama genelinde tek depo (yalnızca tarayıcıda çağırın). */
export function getOfflineDb(): KilerOfflineDb {
  if (!instance) instance = new KilerOfflineDb();
  return instance;
}

/** Testler için: sahte IndexedDB ile kurulmuş depoyu tekil örnek yapar. */
export function setOfflineDb(db: KilerOfflineDb | null) {
  instance = db;
}

export function emptyMeta(householdId: string | null, userId: string | null): SyncMeta {
  return { key: "state", householdId, userId, cursor: null, lastSyncAt: null, lastFullSyncAt: null, lastError: null };
}

/**
 * Depoyu bu hane ve kullanıcı için hazırlar. Hane ya da kullanıcı değiştiyse görüntü tabloları
 * temizlenir ve `reset: true` döner (arayüz tam senkron başlatmalı).
 */
export async function prepareOfflineStore(db: KilerOfflineDb, householdId: string, userId: string): Promise<{ reset: boolean }> {
  return db.transaction("rw", [...db.snapshotTables, db.queue, db.meta], async () => {
    const meta = await db.meta.get("state");
    const userChanged = !!meta?.userId && meta.userId !== userId;
    if (meta && meta.householdId === householdId && !userChanged) {
      if (!meta.userId) await db.meta.update("state", { userId });
      return { reset: false };
    }
    await Promise.all(db.snapshotTables.map((t) => t.clear()));
    if (userChanged) await db.queue.clear();
    await db.meta.put(emptyMeta(householdId, userId));
    return { reset: true };
  });
}

/** Her şeyi siler (ör. hane üyeliği sona erdiyse). */
export async function clearOfflineStore(db: KilerOfflineDb): Promise<void> {
  await db.transaction("rw", [...db.snapshotTables, db.queue, db.meta], async () => {
    await Promise.all([...db.snapshotTables, db.queue, db.meta].map((t) => t.clear()));
  });
}
