"use server";

import { redirect } from "next/navigation";
import { type ActionResult, runAction, UserError } from "@/lib/actions/result";
import { db } from "@/lib/db/client";
import { removeMember } from "@/lib/services/invites";
import { deleteHousehold, firstMembershipHousehold, householdNameMatches } from "@/lib/services/settings";
import { assertHousehold, setActiveHousehold, sharing } from "../_lib/server";

/** Haneden ayrılır (her rol). Hanenin tek sahibi ayrılamaz. */
export async function leaveHouseholdAction(householdId: string): Promise<ActionResult<string>> {
  const res = await runAction(async () => {
    const ctx = await assertHousehold(householdId, "viewer");
    await sharing(removeMember(db, ctx.householdId, ctx.user.id, { self: true }));
    const next = await firstMembershipHousehold(db, ctx.user.id);
    await setActiveHousehold(next);
    return next ? "/pano" : "/kurulum";
  });
  if (res.ok) redirect(res.data);
  return res;
}

/**
 * Haneyi ve tüm verisini kalıcı olarak siler (yalnızca sahip). Onay için hane adının yazılması gerekir.
 */
export async function deleteHouseholdAction(input: { householdId: string; confirmName: string }): Promise<ActionResult<string>> {
  const res = await runAction(async () => {
    const ctx = await assertHousehold(input?.householdId, "owner");
    if (!householdNameMatches(String(input.confirmName ?? ""), ctx.household.name)) {
      throw new UserError("Onay için hane adını aynen yazın.");
    }
    await deleteHousehold(db, ctx.householdId);
    const next = await firstMembershipHousehold(db, ctx.user.id);
    await setActiveHousehold(next);
    return next ? "/pano" : "/kurulum";
  });
  if (res.ok) redirect(res.data);
  return res;
}
