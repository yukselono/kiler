"use server";

import { refresh } from "next/cache";
import { createElement } from "react";
import { z } from "zod";
import { type ActionResult, runAction, UserError } from "@/lib/actions/result";
import { db } from "@/lib/db/client";
import { sendEmail } from "@/lib/email/send";
import { InviteEmail } from "@/lib/email/templates/invite";
import { env, isDevMailbox, isDevMailboxVisible } from "@/lib/env";
import { roleLabel } from "@/lib/i18n/tr";
import {
  changeMemberRole,
  createInvite,
  getUserDisplayName,
  INVITE_EMAIL_SUBJECT,
  inviteInputSchema,
  inviteUrl,
  removeMember,
  revokeInvite,
} from "@/lib/services/invites";
import { assertHousehold, parseInput, sharing } from "../_lib/server";

export interface InviteResult {
  /** Paylaşmak için bağlantı (yalnızca davet edene bir kez gösterilir; token veritabanında saklanmaz) */
  url: string;
  email: string;
  /** sent: gönderildi · dev: e-posta hizmeti yapılandırılmamış (gönderilmedi) · failed: gönderilemedi */
  delivery: "sent" | "dev" | "failed";
  /** Geliştirme posta kutusu (/dev/posta) görünür mü */
  devMailboxVisible: boolean;
}

/** E-postayla davet (yalnızca sahip). Token'ın yalnızca SHA-256 özeti saklanır; bağlantı 7 gün geçerlidir. */
export async function inviteMemberAction(input: {
  householdId: string;
  email: string;
  role: "editor" | "viewer";
}): Promise<ActionResult<InviteResult>> {
  return runAction(async () => {
    const ctx = await assertHousehold(input?.householdId, "owner");
    const data = parseInput(inviteInputSchema, { email: input.email, role: input.role });
    const { token, invite } = await sharing(
      createInvite(db, { householdId: ctx.householdId, email: data.email, role: data.role, invitedBy: ctx.user.id }),
    );
    const url = inviteUrl(env.appUrl, token);
    const inviterName = await getUserDisplayName(db, ctx.user.id);
    const sent = await sendEmail({
      to: invite.email,
      // Konu sabit: hane ve kişi adları (kullanıcı metni) yalnızca gövdede, React Email kaçışıyla görünür.
      subject: INVITE_EMAIL_SUBJECT,
      react: createElement(InviteEmail, {
        householdName: ctx.household.name,
        inviterName,
        roleLabel: roleLabel[data.role],
        url,
      }),
      kind: "invite",
    });
    refresh();
    const delivery = !sent.ok ? "failed" : isDevMailbox() ? "dev" : "sent";
    return { url, email: invite.email, delivery, devMailboxVisible: isDevMailboxVisible() };
  });
}

/** Bekleyen daveti iptal eder (yalnızca sahip): bağlantı hemen geçersiz olur. */
export async function revokeInviteAction(householdId: string, inviteId: string): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await assertHousehold(householdId, "owner");
    const id = parseInput(z.uuid("Davet bulunamadı."), inviteId);
    await sharing(revokeInvite(db, ctx.householdId, id));
    refresh();
    return undefined;
  });
}

const roleSchema = z.enum(["owner", "editor", "viewer"], { error: "Geçersiz rol." });

/** Üyenin rolünü değiştirir (yalnızca sahip). Son sahip düşürülemez. */
export async function changeRoleAction(
  householdId: string,
  userId: string,
  role: "owner" | "editor" | "viewer",
): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await assertHousehold(householdId, "owner");
    const target = parseInput(z.string().min(1, "Üye bulunamadı.").max(200), userId);
    const nextRole = parseInput(roleSchema, role);
    await sharing(changeMemberRole(db, ctx.householdId, target, nextRole));
    refresh();
    return undefined;
  });
}

/** Üyeyi haneden çıkarır (yalnızca sahip). Son sahip çıkarılamaz; kendiniz için "Haneden ayrıl" kullanılır. */
export async function removeMemberAction(householdId: string, userId: string): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await assertHousehold(householdId, "owner");
    const target = parseInput(z.string().min(1, "Üye bulunamadı.").max(200), userId);
    if (target === ctx.user.id) {
      throw new UserError("Kendinizi çıkarmak için Ayarlar → Hesap → Haneden ayrıl'ı kullanın.");
    }
    await sharing(removeMember(db, ctx.householdId, target));
    refresh();
    return undefined;
  });
}
