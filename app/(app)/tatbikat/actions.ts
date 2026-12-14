"use server";

import { refresh } from "next/cache";
import { type ActionResult, runAction } from "@/lib/actions/result";
import { assertMember } from "@/lib/dal";
import { todayInTz } from "@/lib/dates";
import { db } from "@/lib/db/client";
import { type DrillInput, recordDrill } from "@/lib/services/drill";

/** Biten tatbikatı kaydeder; bir sonraki hatırlatma tarihini döndürür. */
export async function saveDrillAction(input: DrillInput): Promise<ActionResult<{ nextDueOn: string }>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    const nextDueOn = await recordDrill(db, ctx.householdId, ctx.user.id, input, todayInTz(ctx.household.timezone));
    refresh();
    return { nextDueOn };
  });
}
