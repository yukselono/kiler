"use server";

import { and, eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { type ActionResult, runAction, UserError } from "@/lib/actions/result";
import { assertMember } from "@/lib/dal";
import { todayInTz } from "@/lib/dates";
import { db } from "@/lib/db/client";
import { orders } from "@/lib/db/schema";
import {
  createOrder,
  markLineReceived,
  OrderError,
  type OrderInput,
  type OrderLinePatch,
  type OrderPatch,
  updateOrder,
  updateOrderLine,
} from "@/lib/services/orders";

async function orderErrors<T>(p: Promise<T>): Promise<T> {
  try {
    return await p;
  } catch (e) {
    if (e instanceof OrderError) throw new UserError(e.message);
    throw e;
  }
}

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

/** Sipariş satırını düzenler: ad, adet, tutar, teslim tarihi, katalog kalemi bağlantısı (düzenleyici). */
export async function updateOrderLineAction(lineId: string, patch: OrderLinePatch): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    await orderErrors(updateOrderLine(db, ctx.householdId, lineId, patch));
    refresh();
    return undefined;
  });
}

/** Sipariş bilgilerini düzenler: site, sipariş no, sipariş tarihi, not (düzenleyici). */
export async function updateOrderAction(orderId: string, patch: OrderPatch): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    await orderErrors(updateOrder(db, ctx.householdId, orderId, patch));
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
