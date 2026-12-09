"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { type ActionResult, runAction, UserError } from "@/lib/actions/result";
import { AuthError, getCurrentUser, HOUSEHOLD_COOKIE } from "@/lib/dal";
import { todayInTz } from "@/lib/dates";
import { db } from "@/lib/db/client";
import { env } from "@/lib/env";
import { type OnboardingInput, onboardingSchema } from "@/lib/schemas";
import { createHousehold } from "@/lib/services/household";
import { assertCanCreateHousehold, SharingError } from "@/lib/services/invites";

export async function completeOnboarding(input: OnboardingInput): Promise<ActionResult<string>> {
  const res = await runAction(async () => {
    const user = await getCurrentUser();
    if (!user) throw new AuthError("Oturum açmanız gerekiyor.", 401);
    const data = onboardingSchema.parse(input);
    // Kötüye kullanıma karşı: kullanıcı başına sahip olunabilecek hane sayısı sınırlı.
    try {
      await assertCanCreateHousehold(db, user.id);
    } catch (e) {
      if (e instanceof SharingError) throw new UserError(e.message);
      throw e;
    }
    const householdId = await createHousehold(db, user.id, data, todayInTz(env.defaultTz));
    (await cookies()).set(HOUSEHOLD_COOKIE, householdId, {
      httpOnly: true,
      sameSite: "lax",
      secure: env.isProduction,
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
    });
    return householdId;
  });
  if (res.ok) redirect("/plan?ilk=1");
  return res;
}
