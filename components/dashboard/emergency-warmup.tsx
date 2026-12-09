"use client";

/**
 * Panoda görünmez ön yükleme: kesinti modu ve aile kartı bağlantı yokken de açılabilsin diye
 * - hanenin stoğu cihazdaki depoya (IndexedDB) eşitlenir (tur modu ile aynı depo),
 * - `/kesinti` ve `/aile-karti` sayfaları service worker'ın "kiler-acil" önbelleğine yazılır (app/sw.ts).
 * Yalnızca bağlantı varken, service worker etkinken ve birkaç saatte bir çalışır. Çıkışta önbellek silinir (lib/pwa.ts).
 */
import { useEffect } from "react";
import { getOfflineDb, prepareOfflineStore } from "@/lib/offline/db";
import { syncNow } from "@/lib/offline/sync";

const EMERGENCY_CACHE = "kiler-acil";
const PAGES = ["/kesinti", "/aile-karti"] as const;
const EVERY_MS = 6 * 60 * 60 * 1000;
const STAMP_KEY = "kiler-acil-hazir";

async function warm(householdId: string, userId: string) {
  const { reset } = await prepareOfflineStore(getOfflineDb(), householdId, userId);
  await syncNow({ full: reset });
  const cache = await caches.open(EMERGENCY_CACHE);
  for (const path of PAGES) {
    const res = await fetch(path, { credentials: "same-origin", headers: { Accept: "text/html" }, cache: "no-store" });
    // Oturum düşmüşse (giriş sayfasına yönlendirme) ya da hata varsa eski kopya korunur.
    if (res.ok && !res.redirected && (res.headers.get("content-type") ?? "").includes("text/html")) await cache.put(path, res);
  }
}

export function EmergencyWarmup({ householdId, userId }: { householdId: string; userId: string }) {
  useEffect(() => {
    if (typeof window === "undefined" || !navigator.onLine || !("caches" in window) || !navigator.serviceWorker?.controller) return;
    const key = `${STAMP_KEY}:${householdId}:${userId}`;
    const last = Number(window.localStorage.getItem(key) ?? 0);
    // Pano çizildikten sonra, boşta. Çıkışta önbellek silindiyse süre dolmasa da yeniden yüklenir.
    const t = window.setTimeout(() => {
      void caches
        .open(EMERGENCY_CACHE)
        .then((c) => c.match(PAGES[0]))
        .then((hit) => {
          if (hit && Date.now() - last < EVERY_MS) return;
          return warm(householdId, userId).then(() => window.localStorage.setItem(key, String(Date.now())));
        })
        .catch((err: unknown) => console.warn("[acil] ön yükleme yapılamadı", err));
    }, 3_000);
    return () => window.clearTimeout(t);
  }, [householdId, userId]);
  return null;
}
