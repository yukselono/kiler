/**
 * Cihazdaki kesinti oturumu (Dexie `outage` tablosu): başlat, türleri değiştir, madde işaretle, bitir.
 * Oturum yalnızca bu cihazdadır (sunucuya gönderilmez); kesintide bağlantı olmayabilir.
 */
import type { KilerOfflineDb } from "@/lib/offline/db";
import { isOutageType, type OutageSession, type OutageType } from "./types";

export async function getActiveOutage(db: KilerOfflineDb, householdId: string): Promise<OutageSession | null> {
  const s = await db.outage.get("current");
  return s && s.householdId === householdId && !s.endedAt ? s : null;
}

/** Yeni oturum başlatır; sürmekte olan varsa türleri birleştirir (işaretler korunur). */
export async function startOutage(db: KilerOfflineDb, householdId: string, types: readonly OutageType[], now: Date = new Date()): Promise<OutageSession> {
  const clean = [...new Set(types.filter(isOutageType))];
  if (clean.length === 0) throw new Error("En az bir kesinti türü seçin.");
  return db.transaction("rw", db.outage, async () => {
    const current = await getActiveOutage(db, householdId);
    const session: OutageSession = current
      ? { ...current, types: [...new Set([...current.types, ...clean])] }
      : { id: "current", householdId, types: clean, startedAt: now.toISOString(), endedAt: null, done: [] };
    await db.outage.put(session);
    return session;
  });
}

export async function setOutageTypes(db: KilerOfflineDb, householdId: string, types: readonly OutageType[]): Promise<void> {
  const clean = [...new Set(types.filter(isOutageType))];
  if (clean.length === 0) throw new Error("En az bir kesinti türü seçin.");
  await db.transaction("rw", db.outage, async () => {
    const current = await getActiveOutage(db, householdId);
    if (current) await db.outage.put({ ...current, types: clean });
  });
}

export async function toggleOutageItem(db: KilerOfflineDb, householdId: string, itemIds: string | readonly string[], done: boolean): Promise<void> {
  await db.transaction("rw", db.outage, async () => {
    const current = await getActiveOutage(db, householdId);
    if (!current) return;
    const set = new Set(current.done);
    for (const id of typeof itemIds === "string" ? [itemIds] : itemIds) {
      if (done) set.add(id);
      else set.delete(id);
    }
    await db.outage.put({ ...current, done: [...set] });
  });
}

export async function endOutage(db: KilerOfflineDb, householdId: string, now: Date = new Date()): Promise<void> {
  await db.transaction("rw", db.outage, async () => {
    const current = await getActiveOutage(db, householdId);
    if (current) await db.outage.put({ ...current, endedAt: now.toISOString() });
  });
}

/**
 * Az önce bitirilen oturumu sürdürür ("Geri al"): işaretler ve türler olduğu gibi kalır. Bu arada yeni bir oturum
 * başlatıldıysa ya da kayıt başka haneye aitse hiçbir şey yapmaz; sürdürülen oturumu (yoksa null) döndürür.
 */
export async function resumeOutage(db: KilerOfflineDb, householdId: string): Promise<OutageSession | null> {
  return db.transaction("rw", db.outage, async () => {
    const s = await db.outage.get("current");
    if (!s || s.householdId !== householdId || !s.endedAt) return null;
    const resumed = { ...s, endedAt: null };
    await db.outage.put(resumed);
    return resumed;
  });
}
