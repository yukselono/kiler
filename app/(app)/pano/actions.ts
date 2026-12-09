"use server";

import { and, eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { type ActionResult, runAction, UserError } from "@/lib/actions/result";
import { assertMember } from "@/lib/dal";
import { db } from "@/lib/db/client";
import { alert } from "@/lib/db/schema";
import { evaluateHousehold } from "@/lib/services/alerts";

const SNOOZE_DAYS = [1, 7, 30] as const;

async function ownedAlert(householdId: string, alertId: string) {
  const [a] = await db
    .select()
    .from(alert)
    .where(and(eq(alert.id, alertId), eq(alert.householdId, householdId)));
  if (!a) throw new UserError("Uyarı bulunamadı.");
  return a;
}

/** "Gördüm": uyarı bir sonraki durum değişikliğine kadar kapanır. */
export async function acknowledgeAlertAction(alertId: string): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    await ownedAlert(ctx.householdId, alertId);
    await db.update(alert).set({ state: "acknowledged" }).where(eq(alert.id, alertId));
    refresh();
    return undefined;
  });
}

/** Erteleme: 1, 7 ya da 30 gün (SPEC §7.2). Süre bitince uyarı yeniden açık sayılır. */
export async function snoozeAlertAction(alertId: string, days = 7): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    await ownedAlert(ctx.householdId, alertId);
    const d = z
      .number()
      .int()
      .refine((n) => (SNOOZE_DAYS as readonly number[]).includes(n), "Erteleme 1, 7 ya da 30 gün olabilir.")
      .safeParse(days);
    if (!d.success) throw new UserError("Erteleme 1, 7 ya da 30 gün olabilir.");
    const until = new Date(Date.now() + d.data * 86_400_000);
    await db.update(alert).set({ state: "snoozed", snoozeUntil: until }).where(eq(alert.id, alertId));
    refresh();
    return undefined;
  });
}

export async function evaluateNowAction(): Promise<ActionResult<number>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    const r = await evaluateHousehold(db, ctx.householdId);
    refresh();
    return r.created + r.reopened;
  });
}
