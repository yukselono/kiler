"use client";

/**
 * Çevrimdışı depo için React kancaları (dexie-react-hooks `useLiveQuery`): veriler Dexie'den okunur,
 * yerel yazmalar ve senkron sonuçları ekrana kendiliğinden yansır.
 */
import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useState, useSyncExternalStore } from "react";
import { isActiveStatus } from "@/lib/sync/protocol";
import { getOfflineDb, type OfflineCatalogItem, type OfflineLocation, type OfflineLot, type OfflineProduct, prepareOfflineStore } from "./db";
import { getSyncStatus, startAutoSync, type SyncStatus, subscribeSyncStatus, syncNow } from "./sync";
import { readSyncLog } from "./sync-log";
import { lotMissingDate, sortTourLots, type TourLot, toTourLot } from "./view";

const collator = new Intl.Collator("tr-TR", { sensitivity: "base", numeric: true });

export type StoreState =
  | { status: "loading" }
  | { status: "ready"; reset: boolean }
  | { status: "unsupported"; error: string };

/**
 * Depoyu bu hane/kullanıcı için hazırlar ve otomatik senkronu başlatır (yüklemede, `online` olayında,
 * her kuyruk eklemesinden sonra ve ~60 sn'de bir). Hane değiştiyse depo temizlenir ve tam senkron yapılır.
 */
export function useOfflineStore(householdId: string, userId: string): StoreState {
  const key = `${householdId}:${userId}`;
  // Sonuç hangi hane/kullanıcı için hazırlandıysa onunla birlikte tutulur; anahtar değişince "loading".
  const [result, setResult] = useState<{ key: string; state: StoreState } | null>(null);
  useEffect(() => {
    let cancelled = false;
    let release: (() => void) | null = null;
    const forKey = `${householdId}:${userId}`;
    prepareOfflineStore(getOfflineDb(), householdId, userId)
      .then(({ reset }) => {
        if (cancelled) return;
        setResult({ key: forKey, state: { status: "ready", reset } });
        release = startAutoSync();
        void syncNow({ full: reset });
      })
      .catch((err: unknown) => {
        console.error("[offline] depo açılamadı", err);
        if (!cancelled) {
          setResult({
            key: forKey,
            state: {
              status: "unsupported",
              error: "Bu tarayıcı cihazda veri saklamaya izin vermiyor (gizli pencere olabilir). Tur modu çevrimdışı çalışamaz.",
            },
          });
        }
      });
    return () => {
      cancelled = true;
      release?.();
    };
  }, [householdId, userId]);
  return result?.key === key ? result.state : LOADING;
}

const LOADING: StoreState = { status: "loading" };

const SERVER_STATUS: SyncStatus = { phase: "idle", error: null, lastSyncAt: null };

export function useSyncStatus(): SyncStatus {
  return useSyncExternalStore(subscribeSyncStatus, getSyncStatus, () => SERVER_STATUS);
}

export function useSyncMeta() {
  return useLiveQuery(() => getOfflineDb().meta.get("state"), []);
}

export function usePendingCount(householdId: string): number | undefined {
  return useLiveQuery(() => getOfflineDb().queue.where("householdId").equals(householdId).count(), [householdId]);
}

/** Senkron günlüğü (reddedilen / çakışan değişiklikler), en yeni başta. */
export function useSyncLog() {
  return useLiveQuery(() => readSyncLog(getOfflineDb()), []);
}

/** Bekleyen kayıtlar: lot kimliği → bekleyen değişiklik sayısı (karttaki "eşitlenmedi" işareti için). */
export function usePendingLotIds(householdId: string): ReadonlySet<string> | undefined {
  return useLiveQuery(async () => {
    const rows = await getOfflineDb().queue.where("householdId").equals(householdId).toArray();
    return new Set(rows.map((r) => r.lotId).filter((id): id is string => !!id));
  }, [householdId]);
}

export function sortLocations(rows: OfflineLocation[]): OfflineLocation[] {
  return [...rows].sort((a, b) => a.sort - b.sort || collator.compare(a.name, b.name));
}

export function useLocations(ready: boolean): OfflineLocation[] | undefined {
  return useLiveQuery(async () => (ready ? sortLocations(await getOfflineDb().locations.toArray()) : undefined), [ready]);
}

export function useCatalog(ready: boolean): OfflineCatalogItem[] | undefined {
  return useLiveQuery(async () => {
    if (!ready) return undefined;
    const rows = await getOfflineDb().catalog.toArray();
    return rows.sort((a, b) => a.sort - b.sort || collator.compare(a.name, b.name));
  }, [ready]);
}

export function useTourState(ready: boolean) {
  return useLiveQuery(async () => (ready ? ((await getOfflineDb().tour.get("current")) ?? null) : undefined), [ready]);
}

export interface TourData {
  lots: OfflineLot[];
  catalogById: Map<string, OfflineCatalogItem>;
  productById: Map<string, OfflineProduct>;
}

/** Etkin lotlar + katalog + ürünler: tek canlı sorgu (konum listesi, kartlar ve özet aynı veriden). */
export function useTourData(ready: boolean): TourData | undefined {
  return useLiveQuery(async () => {
    if (!ready) return undefined;
    const db = getOfflineDb();
    const [lots, catalog, products] = await Promise.all([db.lots.toArray(), db.catalog.toArray(), db.products.toArray()]);
    return {
      lots: lots.filter((l) => isActiveStatus(l.status)),
      catalogById: new Map(catalog.map((c) => [c.id, c])),
      productById: new Map(products.map((p) => [p.id, p])),
    };
  }, [ready]);
}

export function tourLotsAt(data: TourData, locationId: string | null): TourLot[] {
  return sortTourLots(
    data.lots
      .filter((l) => l.locationId === locationId)
      .map((l) => toTourLot(l, data.catalogById.get(l.catalogItemId) ?? null, l.productId ? (data.productById.get(l.productId) ?? null) : null)),
  );
}

export interface LocationStats {
  total: number;
  undated: number;
  needsCheck: number;
}

export function locationStats(data: TourData): Map<string | null, LocationStats> {
  const stats = new Map<string | null, LocationStats>();
  for (const l of data.lots) {
    const s = stats.get(l.locationId) ?? { total: 0, undated: 0, needsCheck: 0 };
    s.total += 1;
    if (lotMissingDate(l, data.catalogById.get(l.catalogItemId) ?? null)) s.undated += 1;
    if (l.needsCheck) s.needsCheck += 1;
    stats.set(l.locationId, s);
  }
  return stats;
}
