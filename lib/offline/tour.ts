/**
 * Tur oturumu (SPEC §5.5 adım 6 "Tur özeti"): turda dolaşılan konumlar, doğrulanan, tarihi girilen ve
 * eklenen lotlar cihazda (Dexie `tour`) tutulur; sayfa yeniden yüklense de kaybolmaz.
 */
import { isActiveStatus } from "@/lib/sync/protocol";
import type { KilerOfflineDb, OfflineCatalogItem, OfflineLocation, OfflineLot, TourState } from "./db";
import { lotMissingDate } from "./view";

export type TourEventKind = "verified" | "dated" | "added";

function fresh(householdId: string, now: Date): TourState {
  return {
    id: "current",
    householdId,
    startedAt: now.toISOString(),
    endedAt: null,
    visitedLocationIds: [],
    verifiedLotIds: [],
    datedLotIds: [],
    addedLotIds: [],
  };
}

function addUnique(list: string[], id: string): string[] {
  return list.includes(id) ? list : [...list, id];
}

/** Sürmekte olan turu döner; yoksa (ya da bittiyse / başka haneninse) yenisini başlatır. */
export async function ensureTour(db: KilerOfflineDb, householdId: string, now = new Date()): Promise<TourState> {
  return db.transaction("rw", db.tour, async () => {
    const cur = await db.tour.get("current");
    if (cur && !cur.endedAt && cur.householdId === householdId) return cur;
    const next = fresh(householdId, now);
    await db.tour.put(next);
    return next;
  });
}

export async function visitLocation(db: KilerOfflineDb, householdId: string, locationId: string): Promise<void> {
  await db.transaction("rw", db.tour, async () => {
    const tour = await ensureTour(db, householdId);
    if (tour.visitedLocationIds.includes(locationId)) return;
    await db.tour.put({ ...tour, visitedLocationIds: [...tour.visitedLocationIds, locationId] });
  });
}

/** Turda bir lot üzerinde işlem yapıldı. Her işlem lotu "doğrulandı" sayar; tarih ve ekleme ayrıca sayılır. */
export async function recordTourEvent(db: KilerOfflineDb, householdId: string, lotId: string, kinds: TourEventKind[]): Promise<void> {
  await db.transaction("rw", db.tour, async () => {
    const tour = await ensureTour(db, householdId);
    const next = { ...tour, verifiedLotIds: addUnique(tour.verifiedLotIds, lotId) };
    if (kinds.includes("dated")) next.datedLotIds = addUnique(tour.datedLotIds, lotId);
    if (kinds.includes("added")) next.addedLotIds = addUnique(tour.addedLotIds, lotId);
    await db.tour.put(next);
  });
}

export async function endTour(db: KilerOfflineDb, now = new Date()): Promise<void> {
  await db.tour.update("current", { endedAt: now.toISOString() });
}

export async function discardTour(db: KilerOfflineDb): Promise<void> {
  await db.tour.delete("current");
}

export interface TourLocationSummary {
  locationId: string;
  name: string;
  /** Konumdaki etkin lot sayısı */
  total: number;
  verified: number;
  dated: number;
  /** Hâlâ tarihi girilmemiş (tarih gerektiren) lotlar */
  undated: number;
}

export interface TourSummary {
  startedAt: string;
  verified: number;
  dated: number;
  added: number;
  locations: TourLocationSummary[];
  /** Turda dolaşılan konumlarda tarihi eksik kalan lotlar */
  undatedVisited: number;
  /** Tüm hanede tarihi eksik lotlar */
  undatedAll: number;
}

/** Tur özetini hesaplar (saf). */
export function summarizeTour(
  tour: TourState,
  lots: readonly OfflineLot[],
  locations: readonly OfflineLocation[],
  catalogById: ReadonlyMap<string, OfflineCatalogItem>,
): TourSummary {
  const active = lots.filter((l) => isActiveStatus(l.status));
  const verified = new Set(tour.verifiedLotIds);
  const dated = new Set(tour.datedLotIds);
  const missing = (l: OfflineLot) => lotMissingDate(l, catalogById.get(l.catalogItemId) ?? null);
  const names = new Map(locations.map((l) => [l.id, l.name]));
  const perLocation = tour.visitedLocationIds.map((locationId) => {
    const here = active.filter((l) => l.locationId === locationId);
    return {
      locationId,
      name: names.get(locationId) ?? "Silinmiş konum",
      total: here.length,
      verified: here.filter((l) => verified.has(l.id)).length,
      dated: here.filter((l) => dated.has(l.id)).length,
      undated: here.filter(missing).length,
    };
  });
  return {
    startedAt: tour.startedAt,
    verified: verified.size,
    dated: dated.size,
    added: tour.addedLotIds.length,
    locations: perLocation,
    undatedVisited: perLocation.reduce((s, l) => s + l.undated, 0),
    undatedAll: active.filter(missing).length,
  };
}
