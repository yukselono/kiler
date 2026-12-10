"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { type ActionResult, runAction, UserError } from "@/lib/actions/result";
import { db } from "@/lib/db/client";
import { clientIpKey } from "@/lib/security/client-ip";
import { consumeRateLimits } from "@/lib/security/rate-limit";
import { claimSignupCode } from "@/lib/services/signup-codes";

const claimInput = z.object({
  code: z.string().max(40, "Davet kodu geçersiz."),
  email: z.email("Geçerli bir e-posta adresi yazın."),
});

/** Kod tahminine karşı IP başına sınır: 10 dakikada 10, günde 30 deneme. */
const CLAIM_RULES = {
  short: { windowMs: 600_000, max: 10 },
  day: { windowMs: 86_400_000, max: 30 },
} as const;

/**
 * Kayıt davet kodunu e-posta adresine ayırır (giriş kodu istenmeden hemen önce). Hesabı olan adreste kod harcanmaz,
 * yanıt yine başarılıdır.
 */
export async function claimSignupCodeAction(code: string, email: string): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const input = claimInput.parse({ code, email: email.trim().toLowerCase() });
    const ip = clientIpKey(await headers());
    const limit = await consumeRateLimits(db, [
      { key: `signup-code:s:${ip}`, rule: CLAIM_RULES.short },
      { key: `signup-code:d:${ip}`, rule: CLAIM_RULES.day },
    ]);
    if (!limit.allowed) throw new UserError("Çok fazla deneme yapıldı. Biraz sonra tekrar deneyin.");
    const res = await claimSignupCode(db, input.code, input.email);
    if (!res.ok) throw new UserError(res.error);
    return undefined;
  });
}
