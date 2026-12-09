/**
 * Better Auth: e-postayla tek kullanımlık kod (SPEC §18: mobilde bağlantı açma sorunu yaşamamak için kod).
 *
 * Kötüye kullanıma karşı (SPEC §16):
 * - İstek sınırı veritabanında tutulur (`rate_limit`): sunucusuz örnekler arasında ortaktır.
 * - Kod gönderimi adres başına ve günlük toplamda sınırlıdır (lib/security/otp-guard.ts).
 * - `SIGNUP_MODE=invite` iken yalnızca hesabı ya da bekleyen daveti olan adresler kod alır ve kayıt olabilir.
 * - Kullanıcı adı temizlenir; bağlantı ve HTML açısı içeren adlar reddedilir (lib/security/names.ts).
 */
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { emailOTP } from "better-auth/plugins/email-otp";
import { createElement } from "react";
import { z } from "zod";
import { db } from "@/lib/db/client";
import { account, rateLimit, session, user, verification } from "@/lib/db/schema";
import { sendEmail } from "@/lib/email/send";
import { OtpEmail } from "@/lib/email/templates/otp";
import { env } from "@/lib/env";
import { checkUserName } from "@/lib/security/names";
import { checkOtpSend, hasPendingInvite, logOtpSkipped, signupMode } from "@/lib/security/otp-guard";

const extraOrigins = (process.env.BETTER_AUTH_TRUSTED_ORIGINS ?? "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

const SEND_OTP_PATH = "/email-otp/send-verification-otp";

/** IP başına sınırlar (pencere saniye). Tam yollar joker kuraldan önce gelmeli: ilk eşleşen kural uygulanır. */
export const OTP_RATE_LIMITS = {
  [SEND_OTP_PATH]: { window: 600, max: 5 },
  "/sign-in/email-otp": { window: 600, max: 10 },
  "/email-otp/check-verification-otp": { window: 600, max: 10 },
  "/email-otp/verify-email": { window: 600, max: 10 },
  "/forget-password/email-otp": { window: 600, max: 5 },
  "/email-otp/*": { window: 600, max: 5 },
};

/** Ad alanı varsa temizler; geçersizse Better Auth hatasıyla reddeder. */
function sanitizeName<T extends { name?: unknown }>(data: T): T {
  if (typeof data.name !== "string") return data;
  const res = checkUserName(data.name);
  if (!res.ok) throw new APIError("BAD_REQUEST", { message: res.error });
  return { ...data, name: res.name };
}

export const auth = betterAuth({
  appName: "Kiler",
  baseURL: env.appUrl,
  secret: process.env.BETTER_AUTH_SECRET,
  trustedOrigins: [env.appUrl, ...extraOrigins],
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: { user, session, account, verification, rateLimit },
  }),
  emailAndPassword: { enabled: false },
  session: {
    expiresIn: 60 * 60 * 24 * 30, // 30 gün (son kullanımdan itibaren; aydınlatma metninde yazılı: /gizlilik)
    updateAge: 60 * 60 * 24,
    cookieCache: { enabled: true, maxAge: 5 * 60 },
  },
  rateLimit: {
    // Varsayılan bellek deposu her sunucusuz örnekte ayrı sayardı; veritabanında tüm örnekler ortak.
    storage: "database",
    customRules: OTP_RATE_LIMITS,
  },
  databaseHooks: {
    user: {
      create: {
        async before(data) {
          if (signupMode() === "invite" && !(await hasPendingInvite(db, data.email))) {
            throw new APIError("FORBIDDEN", {
              message: "Kiler şu an yalnızca davetle kullanılabiliyor. Bir hane sahibinden davet isteyin.",
            });
          }
          return { data: sanitizeName(data) };
        },
      },
      update: {
        async before(data) {
          return { data: sanitizeName(data) };
        },
      },
    },
  },
  hooks: {
    // Sınıra takılan istekte kod hiç üretilmez: önceki (gönderilmiş) kod geçerli kalır. Yanıt normal yanıtla aynıdır.
    before: createAuthMiddleware(async (ctx) => {
      if (ctx.path !== SEND_OTP_PATH) return;
      const body = (ctx.body ?? {}) as { email?: unknown; type?: unknown };
      if (typeof body.email !== "string" || typeof body.type !== "string") return;
      const email = body.email.toLowerCase();
      if (!z.email().safeParse(email).success) return; // uç nokta kendi hatasını verir
      const decision = await checkOtpSend(db, { email, type: body.type });
      if (!decision.ok) {
        logOtpSkipped(decision.reason);
        return ctx.json({ success: true });
      }
    }),
  },
  plugins: [
    emailOTP({
      otpLength: 6,
      expiresIn: 10 * 60,
      allowedAttempts: 5,
      storeOTP: "hashed",
      async sendVerificationOTP({ email, otp, type }, ctx) {
        // Kod gönderen diğer uç noktalar (ör. e-posta değiştirme) için aynı sınırlar burada uygulanır;
        // ana uç nokta yukarıdaki hooks.before'da denetlendi.
        if (ctx?.path !== SEND_OTP_PATH) {
          const decision = await checkOtpSend(db, { email, type });
          if (!decision.ok) return logOtpSkipped(decision.reason);
        }
        await sendEmail({
          to: email,
          subject: `Kiler giriş kodunuz: ${otp}`,
          // Kod veritabanında yalnızca hash'li tutulur (storeOTP); gönderim kaydına da düz yazılmasın.
          logSubject: "Kiler giriş kodunuz",
          react: createElement(OtpEmail, { otp }),
          kind: "otp",
        });
      },
    }),
    nextCookies(),
  ],
});

export type Session = typeof auth.$Infer.Session;
