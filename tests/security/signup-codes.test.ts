/**
 * Kayıt davet kodları: süper yönetici üretir, kod bir adrese ayrılır, ayrılmış adres giriş kodu alır ve hesap açar,
 * hesap açılınca kod kullanılmış sayılır. PGlite ile.
 */
import type { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Db } from "@/lib/db/client";
import { signupCode } from "@/lib/db/schema";
import { checkOtpSend, mayCreateAccount } from "@/lib/security/otp-guard";
import { isSuperadmin, superadminEmails } from "@/lib/security/superadmin";
import { purgeExpired } from "@/lib/services/purge";
import {
  CLAIM_HOLD_MS,
  claimSignupCode,
  createSignupCode,
  createSignupCodeSchema,
  formatSignupCode,
  hasClaimedSignupCode,
  listSignupCodes,
  markSignupCodeUsed,
  normalizeSignupCode,
  revokeSignupCode,
} from "@/lib/services/signup-codes";
import { createTestDb, makeUser } from "../settings/db";

const NOW = new Date("2026-12-10T12:00:00Z");
const later = (ms: number) => new Date(NOW.getTime() + ms);
const DAY = 86_400_000;

let db: Db;
let client: PGlite;
let adminId: string;

beforeAll(async () => {
  ({ db, client } = await createTestDb());
  adminId = (await makeUser(db, { email: "yonetici@example.com" })).id;
});
afterAll(async () => {
  await client.close();
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const newCode = (validDays: 7 | 30 | 90 = 30) => createSignupCode(db, { createdBy: adminId, note: null, validDays }, NOW);

describe("süper yönetici", () => {
  it("SUPERADMIN_EMAILS virgülle ayrılır, büyük/küçük harf ve boşluk önemsizdir", () => {
    const env = { SUPERADMIN_EMAILS: " Yonetici@Example.com , ikinci@example.com,," };
    expect([...superadminEmails(env)]).toEqual(["yonetici@example.com", "ikinci@example.com"]);
    expect(isSuperadmin("YONETICI@example.com", env)).toBe(true);
    expect(isSuperadmin("baska@example.com", env)).toBe(false);
    expect(isSuperadmin("yonetici@example.com", {})).toBe(false);
    expect(isSuperadmin(null, env)).toBe(false);
  });
});

describe("kod biçimi", () => {
  it("kod 12 karakter, gruplanmış gösterilir; yazım farkları (küçük harf, tire, O/0, I/L/1) tolere edilir", async () => {
    const { code } = await newCode();
    expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
    expect(normalizeSignupCode(code.toLowerCase().replace(/-/g, " "))).toBe(code.replace(/-/g, ""));
    expect(normalizeSignupCode("abcd-efgh-jkmo")).toBe("ABCDEFGHJKM0");
    expect(normalizeSignupCode("ABCD-EFGH-JKLI")).toBe("ABCDEFGHJK11");
    expect(normalizeSignupCode("ABCD-EFGH")).toBeNull();
    expect(normalizeSignupCode("ABCD-EFGH-JKMU")).toBeNull();
    expect(formatSignupCode("ABCDEFGHJKMN")).toBe("ABCD-EFGH-JKMN");
  });

  it("kodun kendisi saklanmaz; yalnızca özet ve son 4 karakter", async () => {
    const { id, code } = await newCode();
    const [row] = await db.select().from(signupCode).where(eq(signupCode.id, id));
    expect(row.codeHash).toMatch(/^[0-9a-f]{64}$/);
    expect(row.hint).toBe(code.slice(-4));
    expect(JSON.stringify(row)).not.toContain(code.replace(/-/g, ""));
  });

  it("not ve geçerlilik doğrulanır", () => {
    expect(createSignupCodeSchema.parse({ note: "  ", validDays: 30 })).toEqual({ note: null, validDays: 30 });
    expect(createSignupCodeSchema.safeParse({ note: "x", validDays: 45 }).success).toBe(false);
    expect(createSignupCodeSchema.safeParse({ note: "x".repeat(61), validDays: 7 }).success).toBe(false);
  });
});

describe("kodu adrese ayırma", () => {
  it("geçersiz, iptal edilmiş ya da süresi dolmuş kod reddedilir", async () => {
    expect(await claimSignupCode(db, "ZZZZ-ZZZZ-ZZZZ", "a@example.com", NOW)).toMatchObject({ ok: false });
    expect(await claimSignupCode(db, "kısa", "a@example.com", NOW)).toMatchObject({ ok: false });

    const revoked = await newCode();
    expect(await revokeSignupCode(db, revoked.id, NOW)).toBe(true);
    expect(await revokeSignupCode(db, revoked.id, NOW)).toBe(false);
    expect(await claimSignupCode(db, revoked.code, "a@example.com", NOW)).toMatchObject({ ok: false });

    const short = await newCode(7);
    expect(await claimSignupCode(db, short.code, "a@example.com", later(8 * DAY))).toMatchObject({ ok: false });
  });

  it("ayrılan adres giriş kodu alır ve hesap açabilir; başka adres 24 saat bekler", async () => {
    vi.stubEnv("SUPERADMIN_EMAILS", "");
    const { code } = await newCode();
    const email = "yeni@example.com";
    expect(await checkOtpSend(db, { email, now: NOW, mode: "invite", dailyCap: 1000 })).toEqual({ ok: false, reason: "not_invited" });
    expect(await mayCreateAccount(db, email, NOW)).toBe(false);

    expect(await claimSignupCode(db, code, " Yeni@Example.com ", NOW)).toEqual({ ok: true });
    expect(await hasClaimedSignupCode(db, email, NOW)).toBe(true);
    expect(await mayCreateAccount(db, email, NOW)).toBe(true);
    expect(await checkOtpSend(db, { email, now: NOW, mode: "invite", dailyCap: 1000 })).toEqual({ ok: true });
    // Aynı adres yeniden girebilir
    expect(await claimSignupCode(db, code, email, later(60_000))).toEqual({ ok: true });

    // Başka adres: 24 saat içinde alamaz, sonra alabilir (yanlış yazılan adres kodu yakmasın)
    expect(await claimSignupCode(db, code, "diger@example.com", later(3_600_000))).toMatchObject({ ok: false });
    expect(await claimSignupCode(db, code, "diger@example.com", later(CLAIM_HOLD_MS + 120_000))).toEqual({ ok: true });
    expect(await hasClaimedSignupCode(db, email, later(CLAIM_HOLD_MS + 120_000))).toBe(false);
  });

  it("hesap açılınca kod kullanılmış sayılır, adres koddan silinir; başkası kullanamaz", async () => {
    const { id, code } = await newCode();
    const email = "aile@example.com";
    expect(await claimSignupCode(db, code, email, NOW)).toEqual({ ok: true });
    const u = await makeUser(db, { email });
    expect(await markSignupCodeUsed(db, email, u.id, NOW)).toBe(true);

    const [row] = await db.select().from(signupCode).where(eq(signupCode.id, id));
    expect(row).toMatchObject({ usedBy: u.id, claimedEmail: null });
    expect(await hasClaimedSignupCode(db, email, NOW)).toBe(false);
    expect(await claimSignupCode(db, code, "baska@example.com", later(2 * CLAIM_HOLD_MS))).toEqual({
      ok: false,
      error: "Bu davet kodu daha önce kullanılmış.",
    });
    // Kullanan kişi yeniden girerse sorun çıkmaz
    expect(await claimSignupCode(db, code, email, NOW)).toEqual({ ok: true });
    expect(await revokeSignupCode(db, id, NOW)).toBe(false);

    const listed = (await listSignupCodes(db, NOW)).find((c) => c.id === id);
    expect(listed).toMatchObject({ status: "used", email });
  });

  it("hesabı olan adres kodu harcamaz ama yanıt aynıdır", async () => {
    const { id, code } = await newCode();
    await makeUser(db, { email: "eski@example.com" });
    expect(await claimSignupCode(db, code, "eski@example.com", NOW)).toEqual({ ok: true });
    const [row] = await db.select().from(signupCode).where(eq(signupCode.id, id));
    expect(row.claimedEmail).toBeNull();
  });

  it("aynı adrese iki kod ayrıldıysa biri kullanılır, diğeri serbest kalır", async () => {
    const a = await newCode();
    const b = await newCode();
    const email = "iki@example.com";
    await claimSignupCode(db, a.code, email, NOW);
    await claimSignupCode(db, b.code, email, later(1000));
    const u = await makeUser(db, { email });
    await markSignupCodeUsed(db, email, u.id, later(2000));
    const rows = await db.select().from(signupCode).where(eq(signupCode.createdBy, adminId));
    expect(rows.find((r) => r.id === a.id)).toMatchObject({ usedBy: u.id });
    expect(rows.find((r) => r.id === b.id)).toMatchObject({ usedBy: null, claimedEmail: null });
  });

  it("süper yönetici kodsuz hesap açabilir", async () => {
    vi.stubEnv("SUPERADMIN_EMAILS", "kurucu@example.com");
    expect(await mayCreateAccount(db, "kurucu@example.com", NOW)).toBe(true);
    expect(await checkOtpSend(db, { email: "kurucu@example.com", now: NOW, mode: "invite", dailyCap: 1000 })).toEqual({ ok: true });
  });
});

describe("liste ve temizlik", () => {
  it("durumlar doğru hesaplanır; kullanılamaz kod 30 gün sonra silinir", async () => {
    const open = await newCode();
    const claimed = await newCode();
    await claimSignupCode(db, claimed.code, "liste@example.com", NOW);
    const list = await listSignupCodes(db, NOW);
    expect(list.find((c) => c.id === open.id)).toMatchObject({ status: "open", email: null });
    expect(list.find((c) => c.id === claimed.id)).toMatchObject({ status: "claimed", email: "liste@example.com" });
    expect((await listSignupCodes(db, later(31 * DAY))).find((c) => c.id === open.id)?.status).toBe("expired");

    const res = await purgeExpired(db, later(61 * DAY));
    expect(res.deleted.signupCodes).toBeGreaterThan(0);
    expect(await db.select().from(signupCode).where(eq(signupCode.id, open.id))).toHaveLength(0);
  });
});
