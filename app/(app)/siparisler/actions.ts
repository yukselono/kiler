"use server";

import { and, eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { type ActionResult, runAction, UserError } from "@/lib/actions/result";
import { assertMember } from "@/lib/dal";
import { todayInTz } from "@/lib/dates";
import { db } from "@/lib/db/client";
import { orderLine, orders } from "@/lib/db/schema";
import { createOrder, markLineReceived, type OrderInput, ownedOrderLine } from "@/lib/services/orders";

async function ownedOrder(householdId: string, orderId: string) {
  const [o] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.householdId, householdId)));
  if (!o) throw new UserError("Sipariş bulunamadı.");
  return o;
}

export async function createOrderAction(input: OrderInput): Promise<ActionResult<string>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    const o = await createOrder(db, ctx.householdId, input);
    refresh();
    return o.id;
  });
}

export async function setOrderStatusAction(orderId: string, status: "placed" | "shipped" | "delivered" | "cancelled"): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    await ownedOrder(ctx.householdId, orderId);
    const s = z.enum(["placed", "shipped", "delivered", "cancelled"]).parse(status);
    await db.update(orders).set({ status: s }).where(eq(orders.id, orderId));
    refresh();
    return undefined;
  });
}

export async function markLineReceivedAction(lineId: string, received: boolean): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    await markLineReceived(db, ctx.householdId, lineId, todayInTz(ctx.household.timezone), received);
    refresh();
    return undefined;
  });
}

export async function updateOrderLineAction(lineId: string, patch: { eta?: string | null; amount?: number | null }): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    const row = await ownedOrderLine(db, ctx.householdId, lineId);
    if (!row) throw new UserError("Sipariş satırı bulunamadı.");
    const p = z
      .object({
        eta: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .nullish(),
        amount: z.number().min(0).max(10_000_000).nullish(),
      })
      .parse(patch);
    await db.update(orderLine).set(p).where(eq(orderLine.id, lineId));
    refresh();
    return undefined;
  });
}

export async function deleteOrderAction(orderId: string): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    await ownedOrder(ctx.householdId, orderId);
    await db.delete(orders).where(eq(orders.id, orderId));
    refresh();
    return undefined;
  });
}
