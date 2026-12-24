"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

/** En çok bu kadar grup art arda sorulur (grup: 40 ürün) */
const MAX_ROUNDS = 5;

/**
 * Bilgisi eksik gıda varsa sayfa açıldıktan sonra arka planda sordurur, gelince sayıları yeniler. Sunucu işlemi değil
 * istek kullanır: yanıt beklenirken "Tüketildi" gibi düğmeler sıraya girmez. Başarısız olursa eski tahmin kalır.
 */
export function FoodFactsLoader({ householdId, missing }: { householdId: string; missing: number }) {
  const router = useRouter();
  const started = useRef(false);
  useEffect(() => {
    if (!missing || started.current || !navigator.onLine) return;
    started.current = true;
    void (async () => {
      let added = 0;
      try {
        for (let i = 0; i < MAX_ROUNDS; i++) {
          const res = await fetch(`/api/gida-bilgisi?hane=${householdId}`, { method: "POST" });
          if (!res.ok) break;
          const data = (await res.json()) as { added: number; remaining: number };
          added += data.added;
          if (!data.added || !data.remaining) break;
        }
      } catch {
        // Bağlantı koptu: sonraki açılışta yeniden denenir
      }
      if (added) router.refresh();
    })();
  }, [householdId, missing, router]);
  return null;
}
