"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { type ActionResult, runAction } from "@/lib/actions/result";
import { db } from "@/lib/db/client";
import { setRotationAutopilot } from "@/lib/services/rotation-autopilot";
import { assertHousehold, parseInput } from "../_lib/server";

/** Döner kiler otomatik pilotunu açar/kapatır (düzenleyici ve sahip). */
export async function setRotationAutopilotAction(householdId: string, enabled: boolean): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await assertHousehold(householdId, "editor");
    const value = parseInput(z.boolean(), enabled);
    await setRotationAutopilot(db, ctx.householdId, value);
    refresh();
    return undefined;
  });
}
