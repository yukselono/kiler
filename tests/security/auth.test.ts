/**
 * Better Auth yapılandırması (lib/auth.ts) uçtan uca, PGlite ile:
 * - giriş kodu sınırları kod üretilmeden önce uygulanır (önceki kod geçerli kalır), yanıt değişmez;
 * - SIGNUP_MODE=invite: davetsiz adrese kod gitmez, davetsiz kayıt reddedilir;
 * - kullanıcı adı temizlenir, bağlantı içeren ad reddedilir;
 * - veritabanında istek sınırı (rate_limit tablosu Better Auth modeline uyar).
 */
import type { PGlite } from "@electric-sql/pglite";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { emailOTP } from "better-auth/plugins/email-otp";
import { and, desc, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";
import { createTestDb, makeHousehold, makeUser } from "../settings/db";

const holder = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("@/lib/db/client", () => ({
  // lib/auth.ts modül yüklenirken db'ye dokunmaz; ilk istekte test veritabanı hazırdır.
  db: new Proxy(
    {},
    {
      get(_t, prop) {
        const real = holder.db as Record<string | symbol, unknown>;
        const value = real[prop];
        return typeof value === "function" ? (value as (...a: unknown[]) => unknown).bind(real) : value;
      },
    },
  ),
}));

let db: Db;
let client: PGlite;
let auth: (typeof import("@/lib/auth"))["auth"];

beforeAll(async () => {
  ({ db, client } = await createTestDb());
  holder.db = db;
  vi.stubEnv("RESEND_API_KEY", "");
  vi.spyOn(console, "log").mockImplementation(() => {});
  ({ auth } = await import("@/lib/auth"));
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await client.close();
});
beforeEach(() => {
  vi.stubEnv("SIGNUP_MODE", "");
});

let seq = 0;
const freshEmail = () => `auth${++seq}-${Date.now()}@example.com`;

async function otpMails(email: string) {
  return db
    .select()
    .from(schema.emailLog)
    .where(and(eq(schema.emailLog.to, email), eq(schema.emailLog.kind, "otp")))
    .orderBy(desc(schema.emailLog.createdAt));
}
const codeOf = (row: { text: string | null }) => row.text?.match(/\b(\d{6})\b/)?.[1] ?? "";

const sendOtp = (email: string) => auth.api.sendVerificationOTP({ body: { email, type: "sign-in" } });
const signIn = (email: string, otp: string, name?: string) => auth.api.signInEmailOTP({ body: { email, otp, ...(name !== undefined ? { name } : {}) } });

async function errorOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as Error).message;
  }
}

describe("giriş kodu sınırları", () => {
  it("60 saniye içinde ikinci istek aynı yanıtı alır, kod gönderilmez ve ilk kod geçerli kalır", async () => {
    const email = freshEmail();
    expect(await sendOtp(email)).toEqual({ success: true });
    const [first] = await otpMails(email);
    expect(first).toBeDefined();

    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await sendOtp(email)).toEqual({ success: true });
    expect(await otpMails(email)).toHaveLength(1);
    // Günlükte adres yok, yalnızca neden
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("60 saniye"));
    expect(JSON.stringify(warn.mock.calls)).not.toContain(email);
    warn.mockRestore();

    const res = await signIn(email, codeOf(first));
    expect(res.user.email).toBe(email);
  });
});

describe("davetle kayıt modu (SIGNUP_MODE=invite)", () => {
  it("davetsiz adrese kod gitmez; davetli ve kayıtlı adreslere gider", async () => {
    vi.stubEnv("SIGNUP_MODE", "invite");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const stranger = freshEmail();
    expect(await sendOtp(stranger)).toEqual({ success: true });
    expect(await otpMails(stranger)).toHaveLength(0);

    const owner = await makeUser(db, { email: freshEmail() });
    expect(await sendOtp(owner.email)).toEqual({ success: true });
    expect(await otpMails(owner.email)).toHaveLength(1);

    const hh = await makeHousehold(db, owner);
    const invited = freshEmail();
    await db.insert(schema.invite).values({ householdId: hh.id, email: invited, tokenHash: `h-${invited}`, expiresAt: new Date(Date.now() + 86_400_000) });
    expect(await sendOtp(invited)).toEqual({ success: true });
    const [mail] = await otpMails(invited);
    expect((await signIn(invited, codeOf(mail))).user.email).toBe(invited);
  });

  it("davet kod gönderildikten sonra geçersiz olduysa kayıt reddedilir", async () => {
    vi.stubEnv("SIGNUP_MODE", "invite");
    const owner = await makeUser(db, { email: freshEmail() });
    const hh = await makeHousehold(db, owner);
    const invited = freshEmail();
    const [inv] = await db
      .insert(schema.invite)
      .values({ householdId: hh.id, email: invited, tokenHash: `h-${invited}`, expiresAt: new Date(Date.now() + 86_400_000) })
      .returning();
    await sendOtp(invited);
    const [mail] = await otpMails(invited);
    await db.update(schema.invite).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(schema.invite.id, inv.id));

    expect(await errorOf(signIn(invited, codeOf(mail)))).toMatch(/yalnızca davetle/);
    expect(await db.select().from(schema.user).where(eq(schema.user.email, invited))).toHaveLength(0);
  });

  it("açık modda herkes kayıt olabilir", async () => {
    const email = freshEmail();
    await sendOtp(email);
    const [mail] = await otpMails(email);
    expect((await signIn(email, codeOf(mail))).user.email).toBe(email);
  });
});

describe("kullanıcı adı", () => {
  it("kayıtta ad temizlenir; bağlantı içeren ad reddedilir", async () => {
    const email = freshEmail();
    await sendOtp(email);
    const [mail] = await otpMails(email);
    expect(await errorOf(signIn(email, codeOf(mail), "Bedava hediye www.kotu.example"))).toMatch(/bağlantı/);
    expect(await db.select().from(schema.user).where(eq(schema.user.email, email))).toHaveLength(0);

    const ok = freshEmail();
    await sendOtp(ok);
    const [mail2] = await otpMails(ok);
    const res = await signIn(ok, codeOf(mail2), "  Ayşe \u0007  Yılmaz ");
    expect(res.user.name).toBe("Ayşe Yılmaz");
  });

  it("profil güncellemesinde de aynı kurallar (update-user'ın kullandığı veritabanı kancası)", async () => {
    const u = await makeUser(db, { email: freshEmail(), name: "Eski" });
    const ctx = (await auth.$context) as unknown as {
      internalAdapter: { updateUser: (id: string, data: Record<string, unknown>) => Promise<unknown> };
    };
    await expect(ctx.internalAdapter.updateUser(u.id, { name: "<b>Kalın</b>" })).rejects.toThrow(/bağlantı/);
    await expect(ctx.internalAdapter.updateUser(u.id, { name: "a".repeat(61) })).rejects.toThrow(/60 karakter/);
    await ctx.internalAdapter.updateUser(u.id, { name: "  Yeni   Ad " });
    const [row] = await db.select().from(schema.user).where(eq(schema.user.id, u.id));
    expect(row.name).toBe("Yeni Ad");
    // Ad içermeyen güncellemeler etkilenmez
    await ctx.internalAdapter.updateUser(u.id, { emailVerified: true });
    expect((await db.select().from(schema.user).where(eq(schema.user.id, u.id)))[0].name).toBe("Yeni Ad");
  });
});

describe("veritabanında istek sınırı", () => {
  it("rate_limit tablosu Better Auth modeline uyar; IP başına sınır örnekler arasında ortaktır", async () => {
    const { OTP_RATE_LIMITS } = await import("@/lib/auth");
    const instance = () =>
      betterAuth({
        baseURL: "http://localhost:3000",
        secret: "test-secret-test-secret-test-secret",
        database: drizzleAdapter(db, {
          provider: "pg",
          schema: { user: schema.user, session: schema.session, account: schema.account, verification: schema.verification, rateLimit: schema.rateLimit },
        }),
        rateLimit: { enabled: true, storage: "database", customRules: OTP_RATE_LIMITS },
        plugins: [emailOTP({ async sendVerificationOTP() {} })],
      });
    // İki ayrı örnek (iki sunucusuz kopya gibi) aynı sayacı paylaşır.
    const a = instance();
    const b = instance();
    const request = () =>
      new Request("http://localhost:3000/api/auth/email-otp/send-verification-otp", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.7", origin: "http://localhost:3000" },
        body: JSON.stringify({ email: freshEmail(), type: "sign-in" }),
      });
    const max = OTP_RATE_LIMITS["/email-otp/send-verification-otp"].max;
    const statuses: number[] = [];
    for (let i = 0; i < max + 1; i++) statuses.push((await (i % 2 ? a : b).handler(request())).status);
    expect(statuses.slice(0, max).every((s) => s === 200)).toBe(true);
    expect(statuses[max]).toBe(429);
    const rows = await db.select().from(schema.rateLimit);
    expect(rows.some((r) => r.key.includes("203.0.113.7") && r.count === max)).toBe(true);
  });
});
