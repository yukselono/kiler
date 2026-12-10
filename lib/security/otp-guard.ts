/**
 * Giriş kodu (OTP) gönderim sınırları ve kayıt modu.
 *
 * Better Auth'un IP başına sınırı tek başına yetmez: Resend'in ücretsiz planı günde 100 e-posta gönderir ve
 * saldırgan farklı adreslere kod isteyerek kotayı bitirebilir. Bu yüzden her gönderimden önce `email_log`
 * kayıtlarına bakılır:
 *
 * - Aynı adrese son 60 saniyede kod gittiyse yenisi gönderilmez; saatte en çok 5, 24 saatte en çok 10.
 * - Tüm adreslere 24 saatte gerçekten gönderilen (status = "sent") kod sayısı `OTP_DAILY_CAP`'i (varsayılan 80)
 *   aşamaz: uyarı ve davet e-postalarına yer kalır.
 * - `SIGNUP_MODE=invite` iken kod yalnızca hesabı, bekleyen (süresi dolmamış) hane daveti ya da kendisine ayrılmış
 *   bir kayıt davet kodu (lib/services/signup-codes.ts) olan adrese ve süper yöneticiye (SUPERADMIN_EMAILS) gider.
 *
 * Sınıra takılan istek sessizce atlanır: yanıt aynıdır (adres var mı yok mu anlaşılmasın), günlüğe adres
 * yazılmadan yalnızca neden yazılır.
 *
 * Next.js'e bağlı değildir (testler PGlite ile çalıştırır).
 */
import { and, count, eq, gt, isNull, sql } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { emailLog, invite, user } from "@/lib/db/schema";
import { isSuperadmin } from "@/lib/security/superadmin";
import { hasClaimedSignupCode } from "@/lib/services/signup-codes";

export const OTP_COOLDOWN_MS = 60_000;
export const OTP_MAX_PER_HOUR = 5;
export const OTP_MAX_PER_DAY = 10;
export const OTP_DAILY_CAP_DEFAULT = 80;

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

export type SignupMode = "open" | "invite";

type Env = Record<string, string | undefined>;

/** `SIGNUP_MODE`: `open` (varsayılan, herkes kayıt olabilir) ya da `invite` (yalnızca davetliler). */
export function signupMode(env: Env = process.env): SignupMode {
  return env.SIGNUP_MODE?.trim().toLowerCase() === "invite" ? "invite" : "open";
}

/** `OTP_DAILY_CAP`: tüm adreslere 24 saatte gönderilebilecek en fazla giriş kodu (varsayılan 80). */
export function otpDailyCap(env: Env = process.env): number {
  const raw = env.OTP_DAILY_CAP?.trim();
  if (!raw) return OTP_DAILY_CAP_DEFAULT;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : OTP_DAILY_CAP_DEFAULT;
}

export type OtpBlockReason = "cooldown" | "hourly" | "daily" | "global_cap" | "not_invited";
export type OtpSendDecision = { ok: true } | { ok: false; reason: OtpBlockReason };

export interface OtpSendInput {
  email: string;
  /** Better Auth OTP türü; davet modu denetimi yalnızca "sign-in" için yapılır (diğerleri hesap ister). */
  type?: string;
  now?: Date;
  mode?: SignupMode;
  dailyCap?: number;
}

/** Adrese bekleyen (kabul edilmemiş, süresi dolmamış) bir davet var mı? */
export async function hasPendingInvite(db: Db, email: string, now: Date = new Date()): Promise<boolean> {
  const [row] = await db
    .select({ id: invite.id })
    .from(invite)
    .where(and(eq(invite.email, email.trim().toLowerCase()), isNull(invite.acceptedAt), gt(invite.expiresAt, now)))
    .limit(1);
  return !!row;
}

/**
 * Davetle kayıt modunda bu adres hesap açabilir mi: süper yönetici, bekleyen hane daveti ya da adrese ayrılmış
 * kayıt davet kodu.
 */
export async function mayCreateAccount(db: Db, email: string, now: Date = new Date()): Promise<boolean> {
  return isSuperadmin(email) || (await hasPendingInvite(db, email, now)) || (await hasClaimedSignupCode(db, email, now));
}

async function hasAccount(db: Db, email: string): Promise<boolean> {
  const [row] = await db.select({ id: user.id }).from(user).where(eq(user.email, email)).limit(1);
  return !!row;
}

/** Bu adrese şimdi giriş kodu gönderilebilir mi? */
export async function checkOtpSend(db: Db, input: OtpSendInput): Promise<OtpSendDecision> {
  const email = input.email.trim().toLowerCase();
  const now = input.now ?? new Date();
  const mode = input.mode ?? signupMode();
  const cap = input.dailyCap ?? otpDailyCap();

  if (mode === "invite" && (input.type ?? "sign-in") === "sign-in" && !(await mayCreateAccount(db, email, now))) {
    if (!(await hasAccount(db, email))) return { ok: false, reason: "not_invited" };
  }

  const dayAgo = new Date(now.getTime() - DAY_MS);
  const hourAgo = new Date(now.getTime() - HOUR_MS).toISOString();
  const cooldownStart = new Date(now.getTime() - OTP_COOLDOWN_MS).toISOString();
  const [perEmail] = await db
    .select({
      day: count(),
      hour: sql<number>`count(*) filter (where ${emailLog.createdAt} > ${hourAgo})`.mapWith(Number),
      recent: sql<number>`count(*) filter (where ${emailLog.createdAt} > ${cooldownStart})`.mapWith(Number),
    })
    .from(emailLog)
    .where(and(eq(emailLog.kind, "otp"), sql`lower(${emailLog.to}) = ${email}`, gt(emailLog.createdAt, dayAgo)));
  if ((perEmail?.recent ?? 0) > 0) return { ok: false, reason: "cooldown" };
  if ((perEmail?.hour ?? 0) >= OTP_MAX_PER_HOUR) return { ok: false, reason: "hourly" };
  if ((perEmail?.day ?? 0) >= OTP_MAX_PER_DAY) return { ok: false, reason: "daily" };

  const [global] = await db
    .select({ n: count() })
    .from(emailLog)
    .where(and(eq(emailLog.kind, "otp"), eq(emailLog.status, "sent"), gt(emailLog.createdAt, dayAgo)));
  if ((global?.n ?? 0) >= cap) return { ok: false, reason: "global_cap" };

  return { ok: true };
}

const REASON_TEXT: Record<OtpBlockReason, string> = {
  cooldown: "aynı adrese son 60 saniyede kod gönderildi",
  hourly: `aynı adrese son 1 saatte ${OTP_MAX_PER_HOUR} kod gönderildi`,
  daily: `aynı adrese son 24 saatte ${OTP_MAX_PER_DAY} kod gönderildi`,
  global_cap: "günlük giriş kodu sınırına (OTP_DAILY_CAP) ulaşıldı",
  not_invited: "davetle kayıt modu: adresin hesabı, bekleyen daveti ya da davet kodu yok",
};

/** Atlanan gönderimi adres yazmadan günlüğe yazar. */
export function logOtpSkipped(reason: OtpBlockReason) {
  console.warn(`[giriş kodu] gönderilmedi: ${REASON_TEXT[reason]}`);
}
