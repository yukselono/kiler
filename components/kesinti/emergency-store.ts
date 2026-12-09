"use client";

/**
 * Kesinti modu ve aile kartının cihazdaki kopyaları (IndexedDB): sayfayla gelen veri cihazdakinden yeniyse
 * yazılır; ekranda ikisinin yenisi kullanılır (çevrimdışıyken önbellekteki sayfa eski olabilir).
 */
import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useMemo, useState } from "react";
import { todayInTz } from "@/lib/dates";
import type { FamilyCardData } from "@/lib/family-card/types";
import { type CachedFamilyCard, getOfflineDb } from "@/lib/offline/db";
import type { OutageKit } from "@/lib/outage/types";

/** Kiti cihaza yazar (yalnızca daha yeniyse) ve en yeni kiti döner. */
export function useOutageKit(ready: boolean, kit: OutageKit): OutageKit {
  useEffect(() => {
    if (!ready) return;
    const db = getOfflineDb();
    void db
      .transaction("rw", db.kit, async () => {
        const stored = await db.kit.get(kit.householdId);
        if (!stored || stored.generatedAt < kit.generatedAt) await db.kit.put(kit);
      })
      .catch((err: unknown) => console.error("[kesinti] kit kaydedilemedi", err));
  }, [ready, kit]);
  const stored = useLiveQuery(async () => (ready ? ((await getOfflineDb().kit.get(kit.householdId)) ?? null) : null), [ready, kit.householdId]);
  return stored && stored.generatedAt > kit.generatedAt ? stored : kit;
}

/** Aile kartını cihaza yazar (yalnızca daha yeniyse) ve en yeni kopyayı döner. */
export function useCachedFamilyCard(
  ready: boolean,
  householdId: string,
  householdName: string,
  card: FamilyCardData,
  /** Sayfanın sunucuda üretildiği an (ISO) */
  fetchedAt: string,
): FamilyCardData {
  useEffect(() => {
    if (!ready) return;
    const db = getOfflineDb();
    const entry: CachedFamilyCard = { householdId, householdName, card, cachedAt: fetchedAt };
    void db
      .transaction("rw", db.familyCard, async () => {
        const stored = await db.familyCard.get(householdId);
        if (!stored || stored.cachedAt < fetchedAt) await db.familyCard.put(entry);
      })
      .catch((err: unknown) => console.error("[aile-karti] kopya kaydedilemedi", err));
  }, [ready, householdId, householdName, card, fetchedAt]);
  const stored = useLiveQuery(async () => (ready ? ((await getOfflineDb().familyCard.get(householdId)) ?? null) : null), [ready, householdId]);
  return stored && stored.cachedAt > fetchedAt ? stored.card : card;
}

/**
 * Cihazın bugünü (hanenin saat diliminde). Sayfa önbellekten açıldıysa sunucunun "bugün"ü eski olabilir;
 * ilk çizim sunucu değeriyle (hidrasyon uyuşsun), sonra cihaz saatiyle.
 */
export function useDeviceToday(serverToday: string, timezone: string): string {
  const [today, setToday] = useState(serverToday);
  useEffect(() => {
    const update = () => {
      try {
        setToday(todayInTz(timezone));
      } catch {
        setToday(serverToday);
      }
    };
    update();
    const t = window.setInterval(update, 60_000);
    return () => window.clearInterval(t);
  }, [serverToday, timezone]);
  return useMemo(() => (today < serverToday ? serverToday : today), [today, serverToday]);
}
