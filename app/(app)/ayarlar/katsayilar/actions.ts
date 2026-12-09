"use server";

import { refresh } from "next/cache";
import { buildParamsOverride, paramEditsSchema, validateParamsConsistency } from "@/components/settings/param-fields";
import { type ActionResult, runAction, UserError } from "@/lib/actions/result";
import { db } from "@/lib/db/client";
import { mergeParams, overriddenParamPaths } from "@/lib/engine/params";
import { saveHouseholdParams } from "@/lib/services/settings";
import { assertHousehold, parseInput, recomputeAfterSave, type SaveResult } from "../_lib/server";

export interface SaveParamsInput {
  householdId: string;
  /** Değişen alanlar (yol → değer, saklanan birimde) */
  values: Record<string, unknown>;
  /** Varsayılana dönecek yollar */
  reset: string[];
}

/**
 * Katsayıları kaydeder (düzenleyici). Yalnızca varsayılandan farklı değerler `household.params`'ta saklanır;
 * ardından hedefler yeniden hesaplanır.
 */
export async function saveParamsAction(input: SaveParamsInput): Promise<ActionResult<SaveResult & { overridden: number }>> {
  return runAction(async () => {
    const ctx = await assertHousehold(input?.householdId, "editor");
    const edits = parseInput(paramEditsSchema, { values: input.values, reset: input.reset });
    // Kayıtlı en güncel üstüne yazımlar üzerine uygulanır (başka üyenin değişikliği korunur).
    const next = buildParamsOverride(ctx.household.params, edits);
    const problem = validateParamsConsistency(mergeParams(next));
    if (problem) throw new UserError(problem);
    await saveHouseholdParams(db, ctx.householdId, next);
    const warning = await recomputeAfterSave(ctx);
    refresh();
    return { warning, overridden: overriddenParamPaths(next).length };
  });
}

/** Tüm katsayıları varsayılana döndürür (düzenleyici). */
export async function resetAllParamsAction(householdId: string): Promise<ActionResult<SaveResult>> {
  return runAction(async () => {
    const ctx = await assertHousehold(householdId, "editor");
    await saveHouseholdParams(db, ctx.householdId, {});
    const warning = await recomputeAfterSave(ctx);
    refresh();
    return { warning };
  });
}
