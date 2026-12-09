"use server";

import { refresh } from "next/cache";
import { type ActionResult, runAction } from "@/lib/actions/result";
import { db } from "@/lib/db/client";
import { type HouseholdSettingsInput, householdSettingsSchema, updateHouseholdSettings } from "@/lib/services/settings";
import { assertHousehold, parseInput, recomputeAfterSave, type SaveResult } from "../_lib/server";

/** Hane adı, il, ev özellikleri ve mevsim tarihleri (düzenleyici). Hedefler yeniden hesaplanır. */
export async function saveHouseholdAction(input: HouseholdSettingsInput): Promise<ActionResult<SaveResult>> {
  return runAction(async () => {
    const ctx = await assertHousehold(input?.householdId, "editor");
    const data = parseInput(householdSettingsSchema, input);
    await updateHouseholdSettings(db, ctx.householdId, data);
    const warning = await recomputeAfterSave(ctx);
    refresh();
    return { warning };
  });
}
