"use client";

/**
 * Görünmez senkron bileşeni: otomatik senkronu çalıştırır ve senkron olaylarını Türkçe bildirim
 * olarak gösterir (çakışma → hangi alanların başkası tarafından da değiştirildiği; reddedilen değişiklik).
 *
 * Tur sayfası kendi içinde kullanır. Kuyruğun her sayfadan boşalması için `app/(app)/layout.tsx`
 * içine de `<SyncAgent />` (props'suz) eklenebilir: depo daha önce tur modunda hazırlandıysa çalışır.
 * Birden çok örnek aynı anda bağlansa da bildirimler bir kez gösterilir.
 */
import { useEffect } from "react";
import { toast } from "sonner";
import { getOfflineDb } from "@/lib/offline/db";
import { onSyncEvent, startAutoSync, type SyncEvent, syncNow } from "@/lib/offline/sync";
import { lotTitle } from "@/lib/offline/view";
import { conflictMessage } from "@/lib/sync/labels";

let toastOwners = 0;
let stopToasts: (() => void) | null = null;

async function lotName(lotId: string | null): Promise<string> {
  if (!lotId) return "Ürün";
  const db = getOfflineDb();
  const lot = await db.lots.get(lotId);
  if (!lot) return "Bir lot";
  const [item, product] = await Promise.all([db.catalog.get(lot.catalogItemId), lot.productId ? db.products.get(lot.productId) : undefined]);
  return lotTitle(item ?? null, product ?? null);
}

async function showEvent(e: SyncEvent) {
  if (e.type === "conflicts") {
    for (const c of e.items.slice(0, 5)) {
      toast.warning(conflictMessage(await lotName(c.lotId), c.fields), { duration: 10_000 });
    }
    if (e.items.length > 5) toast.warning(`${e.items.length - 5} lotta daha çakışma vardı; sizin değerleriniz kaydedildi.`);
  } else if (e.type === "rejected") {
    for (const r of e.items.slice(0, 5)) {
      toast.error(`${await lotName(r.lotId)}: ${r.error}`, { duration: 10_000 });
    }
    if (e.items.length > 5) toast.error(`${e.items.length - 5} değişiklik daha kaydedilemedi.`);
  } else if (e.type === "reset") {
    toast.error("Bu haneye erişiminiz yok; cihazdaki tur verileri silindi.");
  }
}

function acquireToasts(): () => void {
  toastOwners += 1;
  if (toastOwners === 1) stopToasts = onSyncEvent((e) => void showEvent(e));
  let released = false;
  return () => {
    if (released) return;
    released = true;
    toastOwners -= 1;
    if (toastOwners === 0) {
      stopToasts?.();
      stopToasts = null;
    }
  };
}

/** Senkron bildirimlerini gösterir (otomatik senkronu başlatmaz). */
export function useSyncToasts() {
  useEffect(() => acquireToasts(), []);
}

export function SyncAgent({ autoStart = true }: { autoStart?: boolean }) {
  useSyncToasts();
  useEffect(() => {
    if (!autoStart) return;
    const release = startAutoSync();
    void syncNow();
    return release;
  }, [autoStart]);
  return null;
}
