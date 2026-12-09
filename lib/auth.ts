/**
 * Better Auth: e-postayla tek kullanımlık kod (SPEC §18: mobilde bağlantı açma sorunu yaşamamak için kod).
 */
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { emailOTP } from "better-auth/plugins/email-otp";
import { createElement } from "react";
import { db } from "@/lib/db/client";
import { account, session, user, verification } from "@/lib/db/schema";
import { sendEmail } from "@/lib/email/send";
import { OtpEmail } from "@/lib/email/templates/otp";
import { env } from "@/lib/env";

const extraOrigins = (process.env.BETTER_AUTH_TRUSTED_ORIGINS ?? "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

export const auth = betterAuth({
  appName: "Kiler",
  baseURL: env.appUrl,
  secret: process.env.BETTER_AUTH_SECRET,
  trustedOrigins: [env.appUrl, ...extraOrigins],
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: { user, session, account, verification },
  }),
  emailAndPassword: { enabled: false },
  session: {
    expiresIn: 60 * 60 * 24 * 30, // 30 gün (son kullanımdan itibaren; aydınlatma metninde yazılı: /gizlilik)
    updateAge: 60 * 60 * 24,
    cookieCache: { enabled: true, maxAge: 5 * 60 },
  },
  plugins: [
    emailOTP({
      otpLength: 6,
      expiresIn: 10 * 60,
      allowedAttempts: 5,
      storeOTP: "hashed",
      async sendVerificationOTP({ email, otp }) {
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
