"use server";

import { and, eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { type ActionResult, runAction, UserError } from "@/lib/actions/result";
import { assertMember } from "@/lib/dal";
import { db } from "@/lib/db/client";
import { alert } from "@/lib/db/schema";
import { acknowledgeAlerts, type AlertUndo, restoreAlerts } from "@/lib/services/alert-list";
import { evaluateHousehold } from "@/lib/services/alerts";
import { dismissSetup } from "@/lib/services/setup";

const SNOOZE_DAYS = [1, 7, 30] as const;

async function ownedAlert(householdId: string, alertId: string) {
  const [a] = await db
    .select()
    .from(alert)
    .where(and(eq(alert.id, alertId), eq(alert.householdId, householdId)));
  if (!a) throw new UserError("Uyarı bulunamadı.");
  return a;
}

/** Uyarının "Geri al" ile dönebileceği önceki durumu (`restoreAlertAction`). */
export interface AlertPreviousState {
  state: "open" | "notified" | "snoozed";
  snoozeUntil: string | null;
}

function previousState(a: { state: string; snoozeUntil: Date | null }): AlertPreviousState | null {
  if (a.state !== "open" && a.state !== "notified" && a.state !== "snoozed") return null;
  return { state: a.state, snoozeUntil: a.snoozeUntil ? a.snoozeUntil.toISOString() : null };
}

/** "Gördüm": uyarı bir sonraki durum değişikliğine kadar kapanır. Geri alma için önceki durumu döndürür. */
export async function acknowledgeAlertAction(alertId: string): Promise<ActionResult<AlertPreviousState | null>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    const prev = await ownedAlert(ctx.householdId, alertId);
    await db.update(alert).set({ state: "acknowledged" }).where(eq(alert.id, alertId));
    refresh();
    return previousState(prev);
  });
}

const previousStateSchema = z.object({
  state: z.enum(["open", "notified", "snoozed"]),
  snoozeUntil: z.iso.datetime({ offset: true }).nullable(),
});

/**
 * "Geri al": "Gördüm" ya da erteleme öncesi duruma döner. Yalnızca kapatılmış/ertelenmiş uyarı geri alınır;
 * bu arada kendiliğinden çözüldüyse (ör. lot tüketildi) dokunulmaz.
 */
export async function restoreAlertAction(alertId: string, previous: AlertPreviousState): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    const current = await ownedAlert(ctx.householdId, alertId);
    const p = previousStateSchema.parse(previous);
    if (current.state === "acknowledged" || current.state === "snoozed") {
      await db
        .update(alert)
        .set({ state: p.state, snoozeUntil: p.state === "snoozed" && p.snoozeUntil ? new Date(p.snoozeUntil) : null })
        .where(eq(alert.id, alertId));
    }
    refresh();
    return undefined;
  });
}

/** Uyarılar sayfasındaki açık uyarıların hepsi için "Gördüm". */
export async function acknowledgeAllAlertsAction(ids: string[]): Promise<ActionResult<AlertUndo>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    const prev = await acknowledgeAlerts(db, ctx.householdId, ids);
    refresh();
    return prev;
  });
}

export async function restoreAlertsAction(prev: AlertUndo): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    await restoreAlerts(db, ctx.householdId, prev);
    refresh();
    return undefined;
  });
}

/** Erteleme: 1, 7 ya da 30 gün (SPEC §7.2). Süre bitince uyarı yeniden açık sayılır. */
export async function snoozeAlertAction(alertId: string, days = 7): Promise<ActionResult<AlertPreviousState | null>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    const prev = await ownedAlert(ctx.householdId, alertId);
    const d = z
      .number()
      .int()
      .refine((n) => (SNOOZE_DAYS as readonly number[]).includes(n), "Erteleme 1, 7 ya da 30 gün olabilir.")
      .safeParse(days);
    if (!d.success) throw new UserError("Erteleme 1, 7 ya da 30 gün olabilir.");
    const until = new Date(Date.now() + d.data * 86_400_000);
    await db.update(alert).set({ state: "snoozed", snoozeUntil: until }).where(eq(alert.id, alertId));
    refresh();
    return previousState(prev);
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

/** "İlk adımlar" kartını kapatır; `undo` ile geri açar. */
export async function dismissSetupAction(undo = false): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    await dismissSetup(db, ctx.householdId, z.boolean().parse(undo));
    refresh();
    return undefined;
  });
}
