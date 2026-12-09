"use server";

import { eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { type ActionResult, runAction } from "@/lib/actions/result";
import { db } from "@/lib/db/client";
import { household } from "@/lib/db/schema";
import { VALVE_TYPES } from "@/lib/engine/valve";
import { assertHousehold, parseInput, recomputeAfterSave, type SaveResult } from "../_lib/server";

const stoveValveSchema = z.object({
  householdId: z.string(),
  /** null: bilmiyorum (katalogdaki kamp ocağının tipi varsayılır) */
  stoveValveType: z.enum(VALVE_TYPES, { error: "Geçersiz valf tipi." }).nullable(),
});

/** Kamp ocağının valf tipi (SPEC §6.4; düzenleyici). Kartuş stoğu buna göre sayılır, hedefler yeniden hesaplanır. */
export async function saveStoveValveAction(input: z.input<typeof stoveValveSchema>): Promise<ActionResult<SaveResult>> {
  return runAction(async () => {
    const ctx = await assertHousehold(input?.householdId, "editor");
    const data = parseInput(stoveValveSchema, input);
    await db.update(household).set({ stoveValveType: data.stoveValveType }).where(eq(household.id, ctx.householdId));
    const warning = await recomputeAfterSave(ctx);
    refresh();
    return { warning };
  });
}
