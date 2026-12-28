"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { linkReceivedLine, markLineReceived, ownedOrderLine, pendingLineOfListItem } from "@/lib/services/orders";
import { type ActionResult, runAction, UserError } from "@/lib/actions/result";
import { assertMember } from "@/lib/dal";
import { todayInTz } from "@/lib/dates";
import { db } from "@/lib/db/client";
import type { SettledListItem } from "@/lib/list-settle";
import { locationSchema } from "@/lib/schemas";
import { evaluateHousehold } from "@/lib/services/alerts";
import { MAX_LOCATIONS, openLocation } from "@/lib/services/household";
import { mergeDuplicateLots, type MergeResult, type MergeUndo, undoMerge } from "@/lib/services/merge-lots";
import { setLotUseRate } from "@/lib/services/use-rates";
import { linkBoughtItem, listItemTitle, settleListForLot } from "@/lib/services/list";
import { productForPick } from "@/lib/services/picks";
import { addReceiptLots, type ReceiptAddInput, type ReceiptAddResult } from "@/lib/services/receipt";
import {
  type BulkLotInput,
  type BulkLotPrev,
  BulkLotError,
  bulkUpdateLots,
  completeCheck,
  consumeLot,
  createLotWithProduct,
  type LotCreateInput,
  lotCreateSchema,
  type LotPatch,
  type NewProductInput,
  restoreLots,
  updateLot,
} from "@/lib/services/lots";

/** Oluşan lot ve onun karşıladığı alışveriş listesi satırları (bildirim: `showSettledToast`). */
export interface CreatedLot {
  id: string;
  settled: SettledListItem[];
  /** Lot bir sipariş satırını karşıladı: satır teslim alındı */
  orderReceived: boolean;
}

/**
 * `listItemId`: lot, alışveriş listesinde alındı işaretlenen bu satırdan oluşuyor. Satır siparişe dönüşmüşse bekleyen
 * sipariş satırı da teslim alınır.
 */
export async function createLotAction(
  input: LotCreateInput & { newProduct?: NewProductInput; listItemId?: string | null },
): Promise<ActionResult<CreatedLot>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    const { newProduct, listItemId, ...rest } = input ?? ({} as typeof input);
    // Önce doğrula: geçersiz girdi hiçbir şey yazmadan reddedilir.
    const lotInput = lotCreateSchema.parse(rest);
    const boughtId = z.uuid().nullish().parse(listItemId);
    const ownLine = lotInput.orderLineId && (await ownedOrderLine(db, ctx.householdId, lotInput.orderLineId));
    const today = todayInTz(ctx.household.timezone);
    // Ürün, lot, sipariş ve liste satırı tek işlemde: biri başarısız olursa hiçbiri yazılmaz.
    const result = await db.transaction(async (tx): Promise<CreatedLot> => {
      const orderLineId = ownLine ? ownLine.line.id : boughtId ? await pendingLineOfListItem(tx, ctx.householdId, boughtId) : null;
      // Ürün önerisinden gelen satır: lot, o ürünün kalorisiyle sayılır
      const title = lotInput.productId || newProduct ? null : ownLine ? ownLine.line.title : boughtId ? await listItemTitle(tx, ctx.householdId, boughtId) : null;
      const productId = title ? await productForPick(tx, ctx.householdId, lotInput.catalogItemId, title) : null;
      const created = await createLotWithProduct(tx, ctx.householdId, ctx.user.id, { ...lotInput, orderLineId, ...(productId ? { productId } : {}) }, newProduct);
      // Siparişten gelen lot: satır bu haneye aitse teslim alındı olarak işaretle ve kaleme bağla.
      if (orderLineId) {
        await markLineReceived(tx, ctx.householdId, orderLineId, today);
        await linkReceivedLine(tx, ctx.householdId, orderLineId, created.catalogItemId, boughtId);
      }
      if (boughtId) await linkBoughtItem(tx, ctx.householdId, boughtId, created.catalogItemId);
      return { id: created.id, settled: await settleListForLot(tx, ctx.householdId, ctx.user.id, created), orderReceived: !!orderLineId };
    });
    refresh();
    return result;
  });
}

export async function updateLotAction(lotId: string, patch: LotPatch, baseVersion?: number): Promise<ActionResult<string[]>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    const { conflicts } = await updateLot(db, ctx.householdId, ctx.user.id, lotId, patch, { baseVersion });
    refresh();
    return conflicts;
  });
}

export async function consumeLotAction(
  lotId: string,
  opts: { amount?: number; status?: "consumed" | "discarded" | "donated" } = {},
): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    await consumeLot(db, ctx.householdId, ctx.user.id, lotId, opts);
    refresh();
    return undefined;
  });
}

/** Envanterde çoklu seçim: taşı ya da tüketildi / atıldı / bağışlandı. Değişen lotların önceki hali döner (Geri al). */
export async function bulkLotAction(input: BulkLotInput): Promise<ActionResult<BulkLotPrev[]>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    const prev = await bulkUpdateLots(db, ctx.householdId, ctx.user.id, input).catch((e: unknown) => {
      throw e instanceof BulkLotError ? new UserError(e.message) : e;
    });
    refresh();
    return prev;
  });
}

/** Taşırken yeni konum açar (düzenleyici); aynı adlı konum varsa onu döndürür. */
export async function openLocationAction(input: { name: string; heated: boolean }): Promise<ActionResult<string>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    const form = locationSchema.pick({ name: true, heated: true }).safeParse(input);
    if (!form.success) throw new UserError(form.error.issues[0].message);
    const id = await openLocation(db, ctx.householdId, form.data, todayInTz(ctx.household.timezone));
    if (!id) throw new UserError(`Bir hanede en fazla ${MAX_LOCATIONS} konum olabilir.`);
    return id;
  });
}

export async function restoreLotsAction(prev: BulkLotPrev[]): Promise<ActionResult<number>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    const n = await restoreLots(db, ctx.householdId, ctx.user.id, prev);
    refresh();
    return n;
  });
}

/** Aynı ürünün ayrı kayıtlarını tek kayda indirir; önceki hal "Geri al" için döner. */
export async function mergeDuplicatesAction(): Promise<ActionResult<MergeResult>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    const result = await mergeDuplicateLots(db, ctx.householdId, ctx.user.id);
    refresh();
    return result;
  });
}

export async function undoMergeAction(prev: MergeUndo): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    await undoMerge(db, ctx.householdId, ctx.user.id, prev);
    refresh();
    return undefined;
  });
}

export async function completeCheckAction(checkId: string): Promise<ActionResult<string | null>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    const next = await completeCheck(db, ctx.householdId, checkId, todayInTz(ctx.household.timezone));
    refresh();
    return next;
  });
}

/** Fişten okunup gözden geçirilen satırları stoğa ekler; listeden düşen satırları döndürür (bildirim ve "Geri al"). */
export async function addReceiptAction(input: ReceiptAddInput): Promise<ActionResult<ReceiptAddResult>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    const result = await addReceiptLots(db, ctx.householdId, ctx.user.id, input, todayInTz(ctx.household.timezone));
    refresh();
    return result;
  });
}

/** Lotun ürünü için aylık tüketim hızı; `null` tahmine döner. Pano ve uyarılar yeni hızla hemen yeniden hesaplanır. */
export async function setUseRateAction(lotId: string, perMonth: number | null): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    const id = z.uuid("Kayıt bulunamadı.").parse(lotId);
    const rate = z.number("Sayı girin.").min(0.01, "En az 0,01 girin.").max(10_000, "Sayı çok büyük.").nullable().parse(perMonth);
    if (!(await setLotUseRate(db, ctx.householdId, id, rate, todayInTz(ctx.household.timezone)))) throw new UserError("Bu kayıt artık stokta değil.");
    await evaluateHousehold(db, ctx.householdId);
    refresh();
    return undefined;
  });
}
