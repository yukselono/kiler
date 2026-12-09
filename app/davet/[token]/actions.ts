"use server";

import { redirect } from "next/navigation";
import { setActiveHousehold, sharing } from "@/app/(app)/ayarlar/_lib/server";
import { type ActionResult, runAction, UserError } from "@/lib/actions/result";
import { AuthError, getCurrentUser } from "@/lib/dal";
import { db } from "@/lib/db/client";
import { acceptInvite } from "@/lib/services/invites";

/**
 * Daveti kabul eder (oturum açmış her kullanıcı): üyelik oluşturulur, davet kullanıldı olarak işaretlenir,
 * hane etkin hane yapılır ve panoya gidilir. Aynı kişinin ikinci tıklaması zararsızdır (yalnızca haneye geçer).
 */
export async function acceptInviteAction(token: string): Promise<ActionResult<undefined>> {
  const res = await runAction(async () => {
    const user = await getCurrentUser();
    if (!user) throw new AuthError("Oturum açmanız gerekiyor.", 401);
    if (typeof token !== "string" || token.length > 256) throw new UserError("Davet bağlantısı geçersiz.");
    const { householdId } = await sharing(acceptInvite(db, { token, userId: user.id }));
    await setActiveHousehold(householdId);
    return undefined;
  });
  if (res.ok) redirect("/pano");
  return res;
}
