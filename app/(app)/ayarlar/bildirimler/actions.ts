"use server";

import { refresh } from "next/cache";
import { type ActionResult, runAction } from "@/lib/actions/result";
import { db } from "@/lib/db/client";
import type { NotifySettings } from "@/lib/notify";
import { notifySettingsSchema, updateMemberNotify } from "@/lib/services/settings";
import { assertHousehold, parseInput } from "../_lib/server";

/** Üyenin kendi bildirim ayarları (her rol; yalnızca kendi üyeliği değişir). */
export async function saveNotifyAction(householdId: string, settings: NotifySettings): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await assertHousehold(householdId, "viewer");
    const data = parseInput(notifySettingsSchema, settings);
    await updateMemberNotify(db, ctx.householdId, ctx.user.id, data);
    refresh();
    return undefined;
  });
}
