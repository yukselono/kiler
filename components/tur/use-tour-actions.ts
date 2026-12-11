"use client";

/**
 * Tur ekranındaki tüm değişiklikler buradan geçer: önce Dexie'ye iyimser yazılır ve kuyruğa eklenir
 * (lib/offline/queue.ts), sonra tur özeti güncellenir. Geri alınabilir işlemler (tüketildi, taşındı,
 * burada değil) "Geri al" düğmeli bildirim gösterir; geri alma da mutlak değerli yeni bir değişikliktir.
 *
 * İşlemler sırayla çalışır (art arda hızlı dokunuşlarda −/+ aynı eski değerden hesaplanmasın diye
 * her işlem lotun güncel halini depodan okur).
 */
import { useMemo, useRef } from "react";
import { toast } from "sonner";
import { getOfflineDb, type OfflineLot } from "@/lib/offline/db";
import { type QueueContext, queueLotCreate, queueLotSplit, queueLotUpdate, queueProductCreate } from "@/lib/offline/queue";
import { recordTourEvent, type TourEventKind } from "@/lib/offline/tour";
import { roundQty } from "@/lib/offline/view";
import type { LotCreatePayload, LotPatchPayload, LotSyncAction, ProductCreatePayload } from "@/lib/sync/protocol";

export interface DateInput {
  dateType: "STT" | "TETT" | "SKT";
  expiresOn: string;
  datePrecision: "day" | "month" | "year";
}

export interface TourActions {
  canEdit: boolean;
  verify(lotId: string): Promise<void>;
  setQuantity(lotId: string, next: number): Promise<void>;
  adjustQuantity(lotId: string, delta: number): Promise<void>;
  consumeAll(lotId: string, title: string): Promise<void>;
  moveTo(lotId: string, title: string, target: { id: string; name: string }): Promise<void>;
  notHere(lotId: string, title: string): Promise<void>;
  claimHere(lotId: string, locationId: string): Promise<void>;
  setDate(lotId: string, date: DateInput): Promise<boolean>;
  splitDate(lotId: string, units: number, date: DateInput): Promise<boolean>;
  setDateType(lotId: string, dateType: DateInput["dateType"]): Promise<void>;
  addLot(input: { product?: { id?: string; create?: ProductCreatePayload }; lot: LotCreatePayload }): Promise<string | null>;
}

function errorText(err: unknown): string {
  if (err && typeof err === "object" && "issues" in err && Array.isArray((err as { issues: unknown[] }).issues)) {
    const first = (err as { issues: { message?: string }[] }).issues[0];
    if (first?.message) return first.message;
  }
  return err instanceof Error && err.message ? err.message : "Bilinmeyen hata";
}

export function useTourActions(params: { householdId: string; userId: string; today: string; canEdit: boolean }): TourActions {
  const { householdId, userId, today, canEdit } = params;
  const chain = useRef<Promise<unknown>>(Promise.resolve());

  return useMemo<TourActions>(() => {
    const ctx = (): QueueContext => ({ db: getOfflineDb(), householdId, userId, today });

    /** Sıralı çalıştırır; hata olursa bildirir ve `fallback` döner. */
    function serial<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
      const run = chain.current.then(async () => {
        if (!canEdit) {
          toast.error("İzleyici rolündesiniz; değişiklik yapamazsınız.");
          return fallback;
        }
        try {
          return await fn();
        } catch (err) {
          console.error("[tur]", err);
          toast.error(`Kaydedilemedi: ${errorText(err)}`);
          return fallback;
        }
      });
      chain.current = run.catch(() => undefined);
      return run;
    }

    async function current(lotId: string): Promise<OfflineLot> {
      const lot = await getOfflineDb().lots.get(lotId);
      if (!lot) throw new Error("Lot cihazda bulunamadı.");
      return lot;
    }

    async function update(lotId: string, patch: LotPatchPayload, kinds: TourEventKind[] = [], action?: LotSyncAction) {
      const lot = await current(lotId);
      await queueLotUpdate(ctx(), lot, patch, action);
      await recordTourEvent(getOfflineDb(), householdId, lotId, kinds);
      return lot;
    }

    /** Değişikliği geri alan mutlak değerli yama (yalnızca değişen alanlar). */
    function inverse(before: OfflineLot, patch: LotPatchPayload): LotPatchPayload {
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(patch)) out[k] = (before as unknown as Record<string, unknown>)[k] ?? null;
      return out as LotPatchPayload;
    }

    function undoToast(message: string, before: OfflineLot, patch: LotPatchPayload, action?: LotSyncAction) {
      toast.success(message, {
        action: {
          label: "Geri al",
          onClick: () => {
            void serial(async () => {
              const lot = await current(before.id);
              await queueLotUpdate(ctx(), lot, inverse(before, patch), action);
              toast("Geri alındı.");
            }, undefined);
          },
        },
      });
    }

    return {
      canEdit,
      verify: (lotId) =>
        serial(async () => {
          const lot = await current(lotId);
          // "Doğru": değişiklik yok, yalnızca doğrulandı (lastVerifiedAt). "Kontrol et" işareti varsa kalkar.
          await update(lotId, lot.needsCheck ? { needsCheck: false } : {}, []);
        }, undefined),
      setQuantity: (lotId, next) =>
        serial(async () => {
          const q = roundQty(next);
          if (!(q > 0)) throw new Error("Miktar sıfırdan büyük olmalı.");
          await update(lotId, { quantity: q });
        }, undefined),
      adjustQuantity: (lotId, delta) =>
        serial(async () => {
          const lot = await current(lotId);
          const next = roundQty(lot.quantity + delta);
          if (next <= 0) {
            const patch: LotPatchPayload = { status: "consumed" };
            const before = await update(lotId, patch, [], "consume");
            undoToast("Lot tükendi olarak işaretlendi.", before, patch, "consume");
            return;
          }
          await update(lotId, { quantity: next });
        }, undefined),
      consumeAll: (lotId, title) =>
        serial(async () => {
          const patch: LotPatchPayload = { status: "consumed" };
          const before = await update(lotId, patch, [], "consume");
          undoToast(`${title}: hepsi tüketildi.`, before, patch, "consume");
        }, undefined),
      moveTo: (lotId, title, target) =>
        serial(async () => {
          const patch: LotPatchPayload = { locationId: target.id, needsCheck: false };
          const before = await update(lotId, patch, [], "move");
          undoToast(`${title} → ${target.name}`, before, patch, "move");
        }, undefined),
      notHere: (lotId, title) =>
        serial(async () => {
          const patch: LotPatchPayload = { locationId: null, needsCheck: true };
          const before = await update(lotId, patch, [], "move");
          undoToast(`${title}: konumu boşaltıldı, "kontrol et" olarak işaretlendi.`, before, patch, "move");
        }, undefined),
      claimHere: (lotId, locationId) =>
        serial(async () => {
          await update(lotId, { locationId, needsCheck: false }, [], "move");
        }, undefined),
      setDate: (lotId, date) =>
        serial(async () => {
          await update(lotId, { dateType: date.dateType, expiresOn: date.expiresOn, datePrecision: date.datePrecision }, ["dated"]);
          return true;
        }, false),
      splitDate: (lotId, units, date) =>
        serial(async () => {
          const lot = await current(lotId);
          const newId = await queueLotSplit(ctx(), lot, units, date);
          const db = getOfflineDb();
          await recordTourEvent(db, householdId, lotId, []);
          await recordTourEvent(db, householdId, newId, ["dated", "added"]);
          return true;
        }, false),
      setDateType: (lotId, dateType) =>
        serial(async () => {
          await update(lotId, { dateType });
        }, undefined),
      addLot: ({ product, lot }) =>
        serial(async () => {
          let productId = product?.id ?? null;
          if (!productId && product?.create) productId = await queueProductCreate(ctx(), product.create);
          const lotId = await queueLotCreate(ctx(), { ...lot, productId }, { settleList: true });
          await recordTourEvent(getOfflineDb(), householdId, lotId, lot.expiresOn ? ["added", "dated"] : ["added"]);
          return lotId;
        }, null as string | null),
    };
  }, [householdId, userId, today, canEdit]);
}
