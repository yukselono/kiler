"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { type ActionResult, runAction, UserError } from "@/lib/actions/result";
import { assertSuperadmin } from "@/lib/dal";
import { db } from "@/lib/db/client";
import { env } from "@/lib/env";
import { createSignupCode, createSignupCodeSchema, revokeSignupCode } from "@/lib/services/signup-codes";

export interface NewSignupCode {
  /** "ABCD-EFGH-JKMN" (yalnızca bu yanıtta gösterilir) */
  code: string;
  /** Kodu doldurulmuş giriş sayfası bağlantısı */
  link: string;
  expiresAt: string;
}

export async function createSignupCodeAction(input: { note: string; validDays: number }): Promise<ActionResult<NewSignupCode>> {
  return runAction(async () => {
    const admin = await assertSuperadmin();
    const parsed = createSignupCodeSchema.parse(input);
    const created = await createSignupCode(db, { createdBy: admin.id, note: parsed.note, validDays: parsed.validDays });
    refresh();
    return {
      code: created.code,
      link: `${env.appUrl}/giris?kod=${encodeURIComponent(created.code)}`,
      expiresAt: created.expiresAt.toISOString(),
    };
  });
}

export async function revokeSignupCodeAction(id: string): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    await assertSuperadmin();
    const ok = await revokeSignupCode(db, z.uuid().parse(id));
    if (!ok) throw new UserError("Bu kod zaten kullanılmış ya da iptal edilmiş.");
    refresh();
    return undefined;
  });
}
