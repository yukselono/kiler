"use server";

import { refresh } from "next/cache";
import { markLineReceived, ownedOrderLine } from "@/lib/services/orders";
import { type ActionResult, runAction } from "@/lib/actions/result";
import { assertMember } from "@/lib/dal";
import { todayInTz } from "@/lib/dates";
import { db } from "@/lib/db/client";
import type { SettledListItem } from "@/lib/list-settle";
import { settleListForLot } from "@/lib/services/list";
import {
  completeCheck,
  consumeLot,
  createLotWithProduct,
  type LotCreateInput,
  lotCreateSchema,
  type LotPatch,
  type NewProductInput,
  updateLot,
} from "@/lib/services/lots";

/** Oluşan lot ve onun karşıladığı alışveriş listesi satırları (bildirim: `showSettledToast`). */
export interface CreatedLot {
  id: string;
  settled: SettledListItem[];
}

export async function createLotAction(input: LotCreateInput & { newProduct?: NewProductInput }): Promise<ActionResult<CreatedLot>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    const { newProduct, ...rest } = input ?? ({} as typeof input);
    // Önce doğrula: geçersiz girdi hiçbir şey yazmadan reddedilir.
    const lotInput = lotCreateSchema.parse(rest);
    let orderLineId = lotInput.orderLineId ?? null;
    if (orderLineId && !(await ownedOrderLine(db, ctx.householdId, orderLineId))) orderLineId = null;
    const today = todayInTz(ctx.household.timezone);
    // Ürün, lot, sipariş ve liste satırı tek işlemde: biri başarısız olursa hiçbiri yazılmaz.
    const result = await db.transaction(async (tx): Promise<CreatedLot> => {
      const created = await createLotWithProduct(tx, ctx.householdId, ctx.user.id, { ...lotInput, orderLineId }, newProduct);
      // Siparişten gelen lot: satır bu haneye aitse teslim alındı olarak işaretle.
      if (orderLineId) await markLineReceived(tx, ctx.householdId, orderLineId, today);
      return { id: created.id, settled: await settleListForLot(tx, ctx.householdId, ctx.user.id, created) };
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

export async function completeCheckAction(checkId: string): Promise<ActionResult<string | null>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    const next = await completeCheck(db, ctx.householdId, checkId, todayInTz(ctx.household.timezone));
    refresh();
    return next;
  });
}
