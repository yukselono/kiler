"use client";

/**
 * Çevrimdışı tüketim kancası (kesinti modu ve mutfak "Tüket" modu): FEFO planını uygular, "Geri al" düğmeli
 * bildirim gösterir. İşlemler sırayla çalışır; her işlem lotların güncel halini depodan okur.
 */
import { useMemo, useRef } from "react";
import { toast } from "sonner";
import { formatNumber } from "@/lib/i18n/tr";
import { applyConsumption, type ConsumeStep, planConsumption, undoConsumption } from "@/lib/offline/consume";
import { getOfflineDb, type OfflineLot } from "@/lib/offline/db";
import type { QueueContext } from "@/lib/offline/queue";

export interface ConsumeRequest {
  /** FEFO sıralı aday lot kimlikleri */
  lotIds: string[];
  /** Kaç paket */
  packs: number;
  /** Bir paketin lot birimindeki karşılığı */
  stepOf: (lot: OfflineLot) => number;
  /** Bildirimde görünen ad */
  title: string;
}

export interface ConsumeOutcome {
  steps: ConsumeStep[];
  shortPacks: number;
}

export function useConsume(params: { householdId: string; userId: string; today: string; canEdit: boolean }) {
  const { householdId, userId, today, canEdit } = params;
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  return useMemo(() => {
    const ctx = (): QueueContext => ({ db: getOfflineDb(), householdId, userId, today });

    function serial<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
      const run = chain.current.then(async () => {
        if (!canEdit) {
          toast.error("İzleyici rolündesiniz; stok değiştiremezsiniz.");
          return fallback;
        }
        try {
          return await fn();
        } catch (err) {
          console.error("[tüket]", err);
          toast.error(`Kaydedilemedi: ${err instanceof Error && err.message ? err.message : "bilinmeyen hata"}`);
          return fallback;
        }
      });
      chain.current = run.catch(() => undefined);
      return run;
    }

    const consume = (req: ConsumeRequest): Promise<ConsumeOutcome | null> =>
      serial(async () => {
        const db = getOfflineDb();
        const lots = (await db.lots.bulkGet(req.lotIds)).filter(
          (l): l is OfflineLot => !!l && (l.status === "active" || l.status === "opened") && l.quantity > 0,
        );
        const plan = planConsumption(lots, req.packs, req.stepOf);
        if (plan.steps.length === 0) {
          toast.error(`${req.title}: stokta tüketilecek lot kalmadı.`);
          return { steps: [], shortPacks: plan.shortPacks };
        }
        const applied = await applyConsumption(ctx(), plan);
        const done = req.packs - plan.shortPacks;
        const finished = applied.filter((s) => s.after <= 0).length;
        const msg =
          `${req.title}: ${formatNumber(done, 2)} paket tüketildi` +
          (finished ? ` (${finished} lot bitti)` : "") +
          (plan.shortPacks > 0 ? `. Stokta yalnızca bu kadar vardı.` : ".");
        toast.success(msg, {
          action: {
            label: "Geri al",
            onClick: () => {
              void serial(async () => {
                await undoConsumption(ctx(), applied);
                toast("Geri alındı.");
              }, undefined);
            },
          },
        });
        return { steps: applied, shortPacks: plan.shortPacks };
      }, null);

    return { consume, canEdit };
  }, [householdId, userId, today, canEdit]);
}
