/**
 * Çevrimdışı tüketim (mutfak "Tüket" modu, kesinti modu "1 tüketildi"): FEFO sırasıyla (son tarihi en
 * yakın önce) lotlardan düşer, kuyruğa mutlak değerli güncellemeler yazar ve geri alma bilgisini döner.
 * Saf kısımlar (`fefoSort`, `planConsumption`) ayrıca test edilir.
 */
import { effectiveExpiry } from "@/lib/engine/gap";
import type { LotPatchPayload, LotSyncAction } from "@/lib/sync/protocol";
import type { OfflineLot } from "./db";
import { type QueueContext, queueLotUpdate } from "./queue";
import { roundQty } from "./view";

type FefoLot = Pick<OfflineLot, "id" | "status" | "dateType" | "expiresOn" | "openedOn" | "useWithinDaysAfterOpen" | "createdAt">;

function expiryOf(l: FefoLot): string {
  return effectiveExpiry({ ...l, slug: "", unit: "", quantity: 0 }).date ?? "9999-12-31";
}

/**
 * Tüketilebilir lotlar FEFO sırasıyla: etkin son tarih (açılmışsa açılış süresi dahil), eşitse açılmış önce,
 * sonra eski kayıt. Çantadaki (in_bag) lotlar evden çıkışa ayrıldığı için dahil değildir.
 */
export function fefoSort<L extends FefoLot & Pick<OfflineLot, "quantity">>(lots: readonly L[]): L[] {
  return lots
    .filter((l) => (l.status === "active" || l.status === "opened") && l.quantity > 0)
    .sort(
      (a, b) =>
        expiryOf(a).localeCompare(expiryOf(b)) ||
        Number(b.status === "opened") - Number(a.status === "opened") ||
        (a.createdAt ?? "").localeCompare(b.createdAt ?? "") ||
        a.id.localeCompare(b.id),
    );
}

export interface ConsumeStep {
  lotId: string;
  /** Lotun önceki miktarı ve durumu (geri alma için) */
  before: { quantity: number; status: OfflineLot["status"] };
  /** Düşülen miktar (lot biriminde) */
  take: number;
  /** Lotun yeni miktarı; 0 ise lot "tüketildi" olur (miktar korunur) */
  after: number;
}

export interface ConsumptionPlan {
  steps: ConsumeStep[];
  /** Düşülemeyen kalan (paket cinsinden); stok yetmediyse > 0 */
  shortPacks: number;
}

/**
 * `packs` paketi FEFO sırasıyla lotlardan düşer. `stepOf(lot)` bir paketin lot birimindeki karşılığıdır
 * (adet → 1, 5 L'lik su → 5). Bir lot yetmezse sıradakine geçer.
 */
export function planConsumption<L extends Pick<OfflineLot, "id" | "quantity" | "status">>(
  lotsFefo: readonly L[],
  packs: number,
  stepOf: (lot: L) => number,
): ConsumptionPlan {
  const steps: ConsumeStep[] = [];
  let remaining = Math.max(0, packs);
  for (const lot of lotsFefo) {
    if (remaining <= 1e-9) break;
    const step = stepOf(lot) > 0 ? stepOf(lot) : 1;
    const available = lot.quantity / step;
    const usePacks = Math.min(remaining, available);
    const take = roundQty(usePacks * step);
    if (!(take > 0)) continue;
    const after = Math.max(0, roundQty(lot.quantity - take));
    steps.push({ lotId: lot.id, before: { quantity: lot.quantity, status: lot.status }, take, after });
    remaining = roundQty(remaining - usePacks);
  }
  return { steps, shortPacks: remaining > 1e-9 ? remaining : 0 };
}

/** Plan adımının yaması: kalan varsa yeni miktar, bittiyse "tüketildi" (son miktar kayıtta kalır). */
export function consumePatch(step: ConsumeStep): LotPatchPayload {
  return step.after > 0 ? { quantity: step.after } : { status: "consumed" };
}

/** Geri alma yaması: önceki miktar ve durum. */
export function undoPatch(step: ConsumeStep): LotPatchPayload {
  return step.after > 0 ? { quantity: step.before.quantity } : { status: step.before.status, quantity: step.before.quantity };
}

const ACTION: LotSyncAction = "consume";

/** Planı uygular (iyimser yazma + kuyruk). Lot o arada silinmiş/değişmişse atlanır; uygulanan adımlar döner. */
export async function applyConsumption(ctx: QueueContext, plan: ConsumptionPlan): Promise<ConsumeStep[]> {
  const applied: ConsumeStep[] = [];
  for (const step of plan.steps) {
    const lot = await ctx.db.lots.get(step.lotId);
    if (!lot) continue;
    await queueLotUpdate(ctx, lot, consumePatch(step), ACTION);
    applied.push(step);
  }
  return applied;
}

/** Uygulanan adımları geri alır (ters sırada). */
export async function undoConsumption(ctx: QueueContext, steps: readonly ConsumeStep[]): Promise<void> {
  for (const step of [...steps].reverse()) {
    const lot = await ctx.db.lots.get(step.lotId);
    if (!lot) continue;
    await queueLotUpdate(ctx, lot, undoPatch(step), ACTION);
  }
}

/**
 * Taranan ürün için tüketilecek lotlar (FEFO): önce aynı ürünün lotları; yoksa aynı katalog kaleminin lotları
 * (ör. farklı marka aynı konserve). Hiçbiri yoksa boş.
 */
export function consumeCandidates<L extends FefoLot & Pick<OfflineLot, "quantity" | "productId" | "catalogItemId">>(
  lots: readonly L[],
  target: { productId: string | null; catalogItemId: string | null },
): { lots: L[]; matchedBy: "product" | "item" | null } {
  if (target.productId) {
    const same = fefoSort(lots.filter((l) => l.productId === target.productId));
    if (same.length) return { lots: same, matchedBy: "product" };
  }
  if (target.catalogItemId) {
    const sameItem = fefoSort(lots.filter((l) => l.catalogItemId === target.catalogItemId));
    if (sameItem.length) return { lots: sameItem, matchedBy: "item" };
  }
  return { lots: [], matchedBy: null };
}
