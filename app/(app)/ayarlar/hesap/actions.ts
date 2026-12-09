"use server";

import { refresh } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { createElement } from "react";
import { type ActionResult, runAction, UserError } from "@/lib/actions/result";
import { auth } from "@/lib/auth";
import { AuthError, getSession, HOUSEHOLD_COOKIE } from "@/lib/dal";
import { db } from "@/lib/db/client";
import { sendEmail } from "@/lib/email/send";
import { AccountDeletionEmail } from "@/lib/email/templates/account-deletion";
import {
  AccountDeletionError,
  deleteAccountWithCode,
  discardDeletionCode,
  issueDeletionCode,
  planAccountDeletion,
  soleOwnerMessage,
} from "@/lib/services/account";
import { removeMember } from "@/lib/services/invites";
import { sessionTokenFor } from "@/lib/services/sessions";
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

/* ------------------------------------------------------------------ */
/* Hesabı silme                                                        */
/* ------------------------------------------------------------------ */

async function requireSession() {
  const s = await getSession();
  if (!s) throw new AuthError("Oturum açmanız gerekiyor.", 401);
  return s;
}

/** Hesap silme hatalarını kullanıcı mesajına çevirir. */
async function accountErrors<T>(p: Promise<T>): Promise<T> {
  try {
    return await p;
  } catch (e) {
    if (e instanceof AccountDeletionError) throw new UserError(e.message);
    throw e;
  }
}

/**
 * Hesap silme onayı için e-postaya 6 haneli kod gönderir (10 dakika geçerli). Tek sahibi olunan ve başka üyesi
 * olan bir hane varsa kod gönderilmez.
 */
export async function requestAccountDeletionCodeAction(): Promise<ActionResult<{ email: string }>> {
  return runAction(async () => {
    const { user } = await requireSession();
    const plan = await planAccountDeletion(db, user.id);
    if (plan.blocking.length > 0) throw new UserError(soleOwnerMessage(plan.blocking));
    const code = await accountErrors(issueDeletionCode(db, user.id));
    const sent = await sendEmail({
      to: user.email,
      subject: `Kiler hesap silme kodunuz: ${code}`,
      // Kod gönderim kaydına yazılmaz.
      logSubject: "Kiler hesap silme kodunuz",
      react: createElement(AccountDeletionEmail, { code }),
      kind: "account_delete",
    });
    if (!sent.ok) {
      await discardDeletionCode(db, user.id);
      throw new UserError("Kod gönderilemedi. Biraz sonra tekrar deneyin.");
    }
    return { email: user.email };
  });
}

/**
 * Hesabı kalıcı olarak siler: e-posta adresi yazılmalı ve e-postadaki kod doğru olmalı. Ardından oturum
 * çerezleri silinir; istemci cihazdaki kopyayı temizleyip giriş sayfasına gider.
 */
export async function deleteAccountAction(input: { code: string; confirmEmail: string }): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const { user } = await requireSession();
    await accountErrors(
      deleteAccountWithCode(db, {
        userId: user.id,
        email: user.email,
        code: String(input?.code ?? ""),
        confirmEmail: String(input?.confirmEmail ?? ""),
      }),
    );
    // Oturum kayıtları silindi; oturum ve önbellek çerezlerini de sil.
    try {
      await auth.api.signOut({ headers: await headers() });
    } catch {
      // Çerez silinemese de oturum veritabanında yok: en geç önbellek süresi (5 dk) sonunda geçersizdir.
    }
    (await cookies()).delete(HOUSEHOLD_COOKIE);
    return undefined;
  });
}

/* ------------------------------------------------------------------ */
/* Oturumlar                                                           */
/* ------------------------------------------------------------------ */

/** Başka bir cihazdaki oturumu kapatır. (Bu cihazdaki oturum istemcide "Çıkış yap" ile kapatılır.) */
export async function revokeSessionAction(sessionId: string): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const s = await requireSession();
    if (typeof sessionId !== "string" || !sessionId) throw new UserError("Oturum bulunamadı.");
    if (sessionId === s.session.id) throw new UserError("Bu cihazdaki oturumu kapatmak için çıkış yapın.");
    const token = await sessionTokenFor(db, s.user.id, sessionId);
    if (!token) throw new UserError("Oturum bulunamadı; zaten kapanmış olabilir.");
    await auth.api.revokeSession({ headers: await headers(), body: { token } });
    refresh();
    return undefined;
  });
}

/** Bu cihaz dışındaki tüm oturumları kapatır. */
export async function revokeOtherSessionsAction(): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    await requireSession();
    await auth.api.revokeOtherSessions({ headers: await headers() });
    refresh();
    return undefined;
  });
}
