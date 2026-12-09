"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { type ActionResult, runAction } from "@/lib/actions/result";
import { db } from "@/lib/db/client";
import type { FamilyCardData } from "@/lib/family-card/types";
import { type FamilyCardInput, saveFamilyCard, setFamilyCardCheck } from "@/lib/services/family-card";
import { assertHousehold, parseInput } from "../ayarlar/_lib/server";

/** Aile kartını kaydeder (düzenleyici ve sahip). */
export async function saveFamilyCardAction(householdId: string, input: FamilyCardInput): Promise<ActionResult<FamilyCardData>> {
  return runAction(async () => {
    const ctx = await assertHousehold(householdId, "editor");
    const card = await saveFamilyCard(db, ctx.householdId, ctx.user.id, input);
    refresh();
    return card;
  });
}

const checkSchema = z.object({ id: z.enum(["anchorFurniture", "knowGasValve", "bagNearExit"]), done: z.boolean() });

/** Deprem hazırlığı maddesini işaretler (düzenleyici ve sahip). */
export async function setQuakeCheckAction(householdId: string, id: string, done: boolean): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await assertHousehold(householdId, "editor");
    const v = parseInput(checkSchema, { id, done });
    await setFamilyCardCheck(db, ctx.householdId, ctx.user.id, v.id, v.done);
    refresh();
    return undefined;
  });
}
