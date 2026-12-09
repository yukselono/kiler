"use server";

import { refresh } from "next/cache";
import { markLineReceived, ownedOrderLine } from "@/lib/services/orders";
import { z } from "zod";
import { type ActionResult, runAction } from "@/lib/actions/result";
import { assertMember } from "@/lib/dal";
import { todayInTz } from "@/lib/dates";
import { db } from "@/lib/db/client";
import { product } from "@/lib/db/schema";
import { completeCheck, consumeLot, createLot, type LotCreateInput, type LotPatch, updateLot } from "@/lib/services/lots";

const newProductSchema = z
  .object({
    brand: z.string().trim().max(80).nullish(),
    name: z.string().trim().min(1, "Ürün adı gerekli.").max(120),
    barcode: z
      .string()
      .trim()
      .regex(/^\d{8,14}$/, "Barkod 8–14 haneli olmalı.")
      .nullish()
      .or(z.literal("").transform(() => null)),
    packSize: z.number().positive().nullish(),
    packUnit: z.string().trim().max(10).nullish(),
    url: z.string().trim().url("Geçerli bir bağlantı girin.").max(500).nullish().or(z.literal("").transform(() => null)),
  })
  .nullish();

export async function createLotAction(
  input: LotCreateInput & { newProduct?: z.input<typeof newProductSchema> },
): Promise<ActionResult<string>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    const np = newProductSchema.parse(input.newProduct);
    let productId = input.productId ?? null;
    if (np) {
      const [p] = await db
        .insert(product)
        .values({
          householdId: ctx.householdId,
          catalogItemId: input.catalogItemId,
          brand: np.brand ?? null,
          name: np.name,
          barcode: np.barcode ?? null,
          packSize: np.packSize ?? null,
          packUnit: np.packUnit ?? null,
          url: np.url ?? null,
          source: "manual",
        })
        .returning({ id: product.id });
      productId = p.id;
    }
    const lotInput = { ...input };
    delete lotInput.newProduct;
    let orderLineId = lotInput.orderLineId ?? null;
    if (orderLineId) {
      // Siparişten gelen lot: satır bu haneye aitse teslim alındı olarak işaretle.
      const owned = await ownedOrderLine(db, ctx.householdId, orderLineId);
      if (owned) await markLineReceived(db, ctx.householdId, orderLineId, todayInTz(ctx.household.timezone));
      else orderLineId = null;
    }
    const row = await createLot(db, ctx.householdId, ctx.user.id, { ...lotInput, productId, orderLineId });
    refresh();
    return row.id;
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
