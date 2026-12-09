"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { type ActionResult, runAction, UserError } from "@/lib/actions/result";
import { AuthError, getCurrentUser, getMembershipFor } from "@/lib/dal";
import { setActiveHousehold } from "./_lib/server";

/** Etkin haneyi değiştirir (kullanıcının üye olduğu haneler arasında). */
export async function switchHouseholdAction(householdId: string): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const user = await getCurrentUser();
    if (!user) throw new AuthError("Oturum açmanız gerekiyor.", 401);
    const id = z.uuid().safeParse(householdId);
    if (!id.success || !(await getMembershipFor(user.id, id.data))) {
      throw new UserError("Bu haneye üye değilsiniz.");
    }
    await setActiveHousehold(id.data);
    refresh();
    return undefined;
  });
}
