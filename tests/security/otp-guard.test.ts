/** Giriş kodu gönderim sınırları (email_log) ve kayıt modu. PGlite ile. */
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/client";
import { emailLog, invite } from "@/lib/db/schema";
import {
  checkOtpSend,
  hasPendingInvite,
  OTP_DAILY_CAP_DEFAULT,
  OTP_MAX_PER_DAY,
  OTP_MAX_PER_HOUR,
  otpDailyCap,
  signupMode,
} from "@/lib/security/otp-guard";
import { createTestDb, makeHousehold, makeUser } from "../settings/db";

const NOW = new Date("2026-06-01T12:00:00Z");
const ago = (ms: number) => new Date(NOW.getTime() - ms);
const S = 1000;
const MIN = 60 * S;
const HOUR = 60 * MIN;

let db: Db;
let client: PGlite;
let seq = 0;

beforeAll(async () => {
  ({ db, client } = await createTestDb());
});
afterAll(async () => {
  await client.close();
});

const freshEmail = () => `kisi${++seq}@example.com`;

async function sent(to: string, at: Date, status: "sent" | "dev" | "failed" = "sent", kind = "otp") {
  await db.insert(emailLog).values({ to, subject: "Kiler giriş kodunuz", kind, status, createdAt: at });
}

/** Testler birbirini etkilemesin diye genel sınır yüksek tutulur (ayrı testte denenir). */
const check = (email: string, extra: Partial<Parameters<typeof checkOtpSend>[1]> = {}) =>
  checkOtpSend(db, { email, now: NOW, mode: "open", dailyCap: 1_000_000, ...extra });

describe("ortam değişkenleri", () => {
  it("SIGNUP_MODE: varsayılan open; yalnızca 'invite' davet modunu açar", () => {
    expect(signupMode({})).toBe("open");
    expect(signupMode({ SIGNUP_MODE: "open" })).toBe("open");
    expect(signupMode({ SIGNUP_MODE: " Invite " })).toBe("invite");
    expect(signupMode({ SIGNUP_MODE: "kapalı" })).toBe("open");
  });

  it("OTP_DAILY_CAP: varsayılan 80; geçersiz değer varsayılana döner", () => {
    expect(otpDailyCap({})).toBe(OTP_DAILY_CAP_DEFAULT);
    expect(OTP_DAILY_CAP_DEFAULT).toBe(80);
    expect(otpDailyCap({ OTP_DAILY_CAP: "" })).toBe(80);
    expect(otpDailyCap({ OTP_DAILY_CAP: "50" })).toBe(50);
    expect(otpDailyCap({ OTP_DAILY_CAP: "0" })).toBe(0);
    expect(otpDailyCap({ OTP_DAILY_CAP: "-3" })).toBe(80);
    expect(otpDailyCap({ OTP_DAILY_CAP: "abc" })).toBe(80);
  });
});

describe("adres başına sınırlar", () => {
  it("ilk kod gönderilir", async () => {
    expect(await check(freshEmail())).toEqual({ ok: true });
  });

  it("son 60 saniyede kod gittiyse yenisi gönderilmez (büyük/küçük harf önemsiz)", async () => {
    const email = freshEmail();
    await sent(email, ago(30 * S));
    expect(await check(email.toUpperCase())).toEqual({ ok: false, reason: "cooldown" });
    expect(await check(email, { now: new Date(NOW.getTime() + 31 * S) })).toEqual({ ok: true });
  });

  it("geliştirici posta kutusu ve başarısız gönderimler de adres sınırına sayılır", async () => {
    const email = freshEmail();
    await sent(email, ago(10 * S), "dev");
    expect(await check(email)).toEqual({ ok: false, reason: "cooldown" });
    const other = freshEmail();
    await sent(other, ago(10 * S), "failed");
    expect(await check(other)).toEqual({ ok: false, reason: "cooldown" });
  });

  it(`saatte en fazla ${OTP_MAX_PER_HOUR}`, async () => {
    const email = freshEmail();
    for (let i = 0; i < OTP_MAX_PER_HOUR; i++) await sent(email, ago((5 + i * 10) * MIN));
    expect(await check(email)).toEqual({ ok: false, reason: "hourly" });
    // En eskisi bir saatin dışına çıkınca yeniden açılır
    expect(await check(email, { now: new Date(NOW.getTime() + 20 * MIN) })).toEqual({ ok: true });
  });

  it(`24 saatte en fazla ${OTP_MAX_PER_DAY}`, async () => {
    const email = freshEmail();
    for (let i = 0; i < OTP_MAX_PER_DAY; i++) await sent(email, ago((2 + i * 2) * HOUR));
    expect(await check(email)).toEqual({ ok: false, reason: "daily" });
    // En eskisi (20 saat önce) 24 saatin dışına çıkınca yeniden açılır
    expect(await check(email, { now: new Date(NOW.getTime() + 5 * HOUR) })).toEqual({ ok: true });
  });

  it("başka türden e-postalar (uyarı, davet) sayılmaz", async () => {
    const email = freshEmail();
    await sent(email, ago(10 * S), "sent", "invite");
    await sent(email, ago(20 * S), "sent", "alert");
    expect(await check(email)).toEqual({ ok: true });
  });
});

describe("günlük genel sınır (OTP_DAILY_CAP)", () => {
  it("yalnızca gerçekten gönderilen (sent) giriş kodları sayılır", async () => {
    // Bu dosyadaki önceki testlerin kayıtlarını da sayarak sınırı ona göre kur.
    const { count, and, eq, gt } = await import("drizzle-orm");
    const [{ n }] = await db
      .select({ n: count() })
      .from(emailLog)
      .where(and(eq(emailLog.kind, "otp"), eq(emailLog.status, "sent"), gt(emailLog.createdAt, ago(24 * HOUR))));
    const cap = n + 2;
    expect(await check(freshEmail(), { dailyCap: cap })).toEqual({ ok: true });
    await sent(freshEmail(), ago(1 * HOUR), "dev");
    await sent(freshEmail(), ago(1 * HOUR), "failed");
    await sent(freshEmail(), ago(25 * HOUR)); // 24 saatin dışında
    expect(await check(freshEmail(), { dailyCap: cap })).toEqual({ ok: true });
    await sent(freshEmail(), ago(1 * HOUR));
    await sent(freshEmail(), ago(2 * HOUR));
    expect(await check(freshEmail(), { dailyCap: cap })).toEqual({ ok: false, reason: "global_cap" });
    expect(await check(freshEmail(), { dailyCap: 0 })).toEqual({ ok: false, reason: "global_cap" });
  });
});

describe("davetle kayıt modu", () => {
  it("kod yalnızca hesabı ya da bekleyen daveti olan adrese gönderilir", async () => {
    const owner = await makeUser(db, { email: "sahip-davet@example.com" });
    const hh = await makeHousehold(db, owner);
    const invite_ = async (email: string, expiresAt: Date, acceptedAt: Date | null = null) =>
      db.insert(invite).values({ householdId: hh.id, email, tokenHash: `h${++seq}`, expiresAt, acceptedAt });

    expect(await check("yabanci@example.com", { mode: "invite" })).toEqual({ ok: false, reason: "not_invited" });
    expect(await check("yabanci@example.com", { mode: "open" })).toEqual({ ok: true });
    // Var olan hesap
    expect(await check("SAHIP-davet@example.com", { mode: "invite" })).toEqual({ ok: true });
    // Bekleyen davet
    await invite_("davetli@example.com", new Date(NOW.getTime() + HOUR));
    expect(await check("Davetli@Example.com", { mode: "invite" })).toEqual({ ok: true });
    expect(await hasPendingInvite(db, "davetli@example.com", NOW)).toBe(true);
    // Süresi dolmuş ya da kabul edilmiş davet sayılmaz
    await invite_("eski@example.com", ago(HOUR));
    await invite_("kabul@example.com", new Date(NOW.getTime() + HOUR), ago(MIN));
    expect(await check("eski@example.com", { mode: "invite" })).toEqual({ ok: false, reason: "not_invited" });
    expect(await check("kabul@example.com", { mode: "invite" })).toEqual({ ok: false, reason: "not_invited" });
    // Hesap gerektiren diğer türlerde davet denetimi yapılmaz (uç nokta zaten hesap ister)
    expect(await check("yabanci@example.com", { mode: "invite", type: "email-verification" })).toEqual({ ok: true });
  });
});
