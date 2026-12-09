/**
 * Engellenen e-posta adresleri (email_suppression). Resend webhook'u kalıcı geri dönme ya da şikâyet bildirince
 * adres eklenir; `sendEmail` bu adreslere göndermez.
 */
import { eq, sql } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { type EmailSuppression, emailSuppression } from "@/lib/db/schema";

export type SuppressionReason = EmailSuppression["reason"];

/** Şikâyet edilmiş adrese yine de gönderilen türler: kullanıcının kendi istediği giriş kodu. */
const COMPLAINT_EXEMPT_KINDS = new Set(["otp"]);

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** "Ad <adres@alan>" ya da "adres@alan" → "adres@alan" (küçük harf). */
export function bareEmail(value: string): string {
  return normalizeEmail(value.match(/<([^>]+)>\s*$/)?.[1] ?? value);
}

export async function findSuppression(db: Db, email: string): Promise<EmailSuppression | null> {
  const [row] = await db.select().from(emailSuppression).where(eq(emailSuppression.email, bareEmail(email)));
  return row ?? null;
}

/** Bu tür e-posta bu kayda rağmen gönderilebilir mi? */
export function isSuppressedFor(row: Pick<EmailSuppression, "reason"> | null, kind: string): boolean {
  if (!row) return false;
  return !(row.reason === "complaint" && COMPLAINT_EXEMPT_KINDS.has(kind));
}

/**
 * Adresi engeller (idempotent: webhook yeniden denenebilir). Geri dönme şikâyetten güçlüdür: bir kez `bounce`
 * olan kayıt şikâyetle `complaint`'e düşmez.
 */
export async function suppressEmail(
  db: Db,
  email: string,
  reason: SuppressionReason,
  info: { detail?: string | null; providerId?: string | null } = {},
) {
  const address = bareEmail(email);
  if (!address.includes("@")) return;
  await db
    .insert(emailSuppression)
    .values({ email: address, reason, detail: info.detail ?? null, providerId: info.providerId ?? null })
    .onConflictDoUpdate({
      target: emailSuppression.email,
      set: {
        reason: sql`case when ${emailSuppression.reason} = 'bounce' then 'bounce' else excluded.reason end`,
        detail: sql`excluded.detail`,
        providerId: sql`excluded.provider_id`,
        updatedAt: new Date(),
      },
    });
}
