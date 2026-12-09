"use server";

/**
 * Etiketin konumu kullanıcının başka bir hanesindeyse etkin haneyi değiştirip tura yönlendirir.
 * Çerez yalnızca Server Function içinde yazılabildiği için sayfa bu işlemi otomatik gönderir.
 * Belirteç ve üyelik burada yeniden doğrulanır (istemciye güvenilmez).
 */
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getCurrentUser, HOUSEHOLD_COOKIE } from "@/lib/dal";
import { env } from "@/lib/env";
import { findLabelForUser } from "./data";

export async function openLabel(formData: FormData): Promise<void> {
  const token = String(formData.get("token") ?? "");
  const back = `/q/${encodeURIComponent(token)}`;
  const user = await getCurrentUser();
  if (!user) redirect(`/giris?next=${encodeURIComponent(back)}`);
  const match = await findLabelForUser(user.id, token);
  if (!match) redirect(back);
  (await cookies()).set(HOUSEHOLD_COOKIE, match.householdId, {
    httpOnly: true,
    sameSite: "lax",
    secure: env.isProduction,
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
  // Etkin hane değişti: önceden açılmış sayfalar yeni haneyle yenilensin.
  revalidatePath("/", "layout");
  redirect(`/tur/${match.locationId}`);
}
