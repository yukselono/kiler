/**
 * Kayıt davet kodları (davetle kayıt modu, `SIGNUP_MODE=invite`).
 *
 * - Kodu süper yönetici üretir: 12 karakter (Crockford base32, ~60 bit), "ABCD-EFGH-JKMN" biçiminde gösterilir.
 *   Veritabanında yalnızca SHA-256 özeti ve son 4 karakteri tutulur; kod bir kez, üretildiği anda gösterilir.
 * - Giriş sayfasında kod + e-posta girilince kod o adrese ayrılır. Ayrılmış kodu olan adrese giriş kodu gider ve
 *   adres hesap açabilir; hesap açılınca kod kullanılmış sayılır, adres koddan silinir.
 * - Bir adrese ayrılmış kod 24 saat boyunca başka adrese ayrılamaz (ardından yeniden ayrılabilir: yanlış yazılan
 *   adres kodu yakmasın). Kullanılmış, iptal edilmiş ya da süresi dolmuş kod kabul edilmez.
 * - Hesabı zaten olan adres kod girerse kod harcanmaz; yanıt aynıdır (adresin hesabı olup olmadığı anlaşılmasın).
 * - Kullanılan, iptal edilen ya da süresi dolan kod (ayrıldığı adresle birlikte) 30 gün sonra temizlik işinde silinir
 *   (lib/services/purge.ts).
 *
 * Next.js'e bağlı değildir (testler PGlite ile çalıştırır).
 */
import { createHash, randomInt } from "node:crypto";
import { and, asc, desc, eq, gt, isNull, lt, or } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/lib/db/client";
import { signupCode, user } from "@/lib/db/schema";

/** Crockford base32: karışan harfler (I, L, O, U) yok. */
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const CODE_LENGTH = 12;
export const CLAIM_HOLD_MS = 24 * 3_600_000;
export const SIGNUP_CODE_VALID_DAYS = [7, 30, 90] as const;
export const SIGNUP_CODE_NOTE_MAX = 60;

export type SignupCodeValidDays = (typeof SIGNUP_CODE_VALID_DAYS)[number];

/** Kullanıcının yazdığı kodu karşılaştırılabilir biçime getirir (boşluk/tire atılır, O→0, I/L→1); geçersizse null. */
export function normalizeSignupCode(raw: string): string | null {
  const s = raw
    .toUpperCase()
    .replace(/[\s-]/g, "")
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1");
  if (s.length !== CODE_LENGTH) return null;
  for (const ch of s) if (!ALPHABET.includes(ch)) return null;
  return s;
}

/** "ABCDEFGHJKMN" → "ABCD-EFGH-JKMN" */
export function formatSignupCode(code: string): string {
  return code.match(/.{1,4}/g)?.join("-") ?? code;
}

export function hashSignupCode(normalized: string): string {
  return createHash("sha256").update(`kiler-signup:${normalized}`, "utf8").digest("hex");
}

function newCode(): string {
  let s = "";
  for (let i = 0; i < CODE_LENGTH; i++) s += ALPHABET[randomInt(ALPHABET.length)];
  return s;
}

export const createSignupCodeSchema = z.object({
  note: z
    .string()
    .trim()
    .max(SIGNUP_CODE_NOTE_MAX, `Not en fazla ${SIGNUP_CODE_NOTE_MAX} karakter olabilir.`)
    .transform((s) => s || null),
  validDays: z.union(SIGNUP_CODE_VALID_DAYS.map((d) => z.literal(d)) as [z.ZodLiteral<7>, z.ZodLiteral<30>, z.ZodLiteral<90>]),
});

export interface CreatedSignupCode {
  id: string;
  /** Biçimlenmiş kod (yalnızca bu yanıtta; veritabanında yok) */
  code: string;
  expiresAt: Date;
}

export async function createSignupCode(
  db: Db,
  input: { createdBy: string; note: string | null; validDays: SignupCodeValidDays },
  now: Date = new Date(),
): Promise<CreatedSignupCode> {
  const code = newCode();
  const expiresAt = new Date(now.getTime() + input.validDays * 86_400_000);
  const [row] = await db
    .insert(signupCode)
    .values({
      codeHash: hashSignupCode(code),
      hint: code.slice(-4),
      note: input.note,
      createdBy: input.createdBy,
      createdAt: now,
      expiresAt,
    })
    .returning({ id: signupCode.id });
  return { id: row.id, code: formatSignupCode(code), expiresAt };
}

/** Kullanılmamış kodu iptal eder. Kullanılmış ya da zaten iptal edilmiş kodda false. */
export async function revokeSignupCode(db: Db, id: string, now: Date = new Date()): Promise<boolean> {
  const rows = await db
    .update(signupCode)
    .set({ revokedAt: now, claimedEmail: null })
    .where(and(eq(signupCode.id, id), isNull(signupCode.usedAt), isNull(signupCode.revokedAt)))
    .returning({ id: signupCode.id });
  return rows.length > 0;
}

export type SignupCodeStatus = "open" | "claimed" | "used" | "expired" | "revoked";

export interface SignupCodeRow {
  id: string;
  hint: string;
  note: string | null;
  createdAt: Date;
  expiresAt: Date;
  status: SignupCodeStatus;
  /** Ayrıldığı adres (yalnızca "claimed") ya da kullanan hesabın adresi (yalnızca "used") */
  email: string | null;
  usedAt: Date | null;
}

export function signupCodeStatus(
  row: { usedAt: Date | null; revokedAt: Date | null; expiresAt: Date; claimedEmail: string | null },
  now: Date = new Date(),
): SignupCodeStatus {
  if (row.usedAt) return "used";
  if (row.revokedAt) return "revoked";
  if (row.expiresAt <= now) return "expired";
  return row.claimedEmail ? "claimed" : "open";
}

/** Süper yönetici listesi: en yeniler önce. */
export async function listSignupCodes(db: Db, now: Date = new Date(), limit = 100): Promise<SignupCodeRow[]> {
  const rows = await db
    .select({
      id: signupCode.id,
      hint: signupCode.hint,
      note: signupCode.note,
      createdAt: signupCode.createdAt,
      expiresAt: signupCode.expiresAt,
      claimedEmail: signupCode.claimedEmail,
      usedAt: signupCode.usedAt,
      revokedAt: signupCode.revokedAt,
      usedByEmail: user.email,
    })
    .from(signupCode)
    .leftJoin(user, eq(user.id, signupCode.usedBy))
    .orderBy(desc(signupCode.createdAt))
    .limit(limit);
  return rows.map((r) => {
    const status = signupCodeStatus(r, now);
    return {
      id: r.id,
      hint: r.hint,
      note: r.note,
      createdAt: r.createdAt,
      expiresAt: r.expiresAt,
      status,
      email: status === "used" ? (r.usedByEmail ?? null) : status === "claimed" ? r.claimedEmail : null,
      usedAt: r.usedAt,
    };
  });
}

export type ClaimResult = { ok: true } | { ok: false; error: string };

const INVALID = "Davet kodu geçersiz ya da süresi dolmuş.";

/**
 * Kodu bu adrese ayırır. Hesabı olan adreste kod harcanmaz ama yanıt yine başarılıdır.
 * Koşullu tek UPDATE: aynı anda iki adres aynı kodu deneyince yalnızca biri alır.
 */
export async function claimSignupCode(db: Db, rawCode: string, rawEmail: string, now: Date = new Date()): Promise<ClaimResult> {
  const code = normalizeSignupCode(rawCode);
  if (!code) return { ok: false, error: INVALID };
  const email = rawEmail.trim().toLowerCase();

  const [row] = await db
    .select({
      id: signupCode.id,
      usedAt: signupCode.usedAt,
      revokedAt: signupCode.revokedAt,
      expiresAt: signupCode.expiresAt,
      claimedEmail: signupCode.claimedEmail,
      usedByEmail: user.email,
    })
    .from(signupCode)
    .leftJoin(user, eq(user.id, signupCode.usedBy))
    .where(eq(signupCode.codeHash, hashSignupCode(code)))
    .limit(1);
  if (!row || row.revokedAt || row.expiresAt <= now) return { ok: false, error: INVALID };
  if (row.usedAt) {
    return row.usedByEmail?.toLowerCase() === email ? { ok: true } : { ok: false, error: "Bu davet kodu daha önce kullanılmış." };
  }

  const [existing] = await db.select({ id: user.id }).from(user).where(eq(user.email, email)).limit(1);
  if (existing) return { ok: true };

  const holdStart = new Date(now.getTime() - CLAIM_HOLD_MS);
  const claimed = await db
    .update(signupCode)
    .set({ claimedEmail: email, claimedAt: now })
    .where(
      and(
        eq(signupCode.id, row.id),
        isNull(signupCode.usedAt),
        isNull(signupCode.revokedAt),
        gt(signupCode.expiresAt, now),
        or(isNull(signupCode.claimedEmail), eq(signupCode.claimedEmail, email), lt(signupCode.claimedAt, holdStart)),
      ),
    )
    .returning({ id: signupCode.id });
  if (claimed.length === 0) {
    return { ok: false, error: "Bu davet kodu şu an başka bir adres için ayrılmış. Yeni bir kod isteyin." };
  }
  return { ok: true };
}

/** Adrese ayrılmış, geçerli bir kod var mı? (giriş kodu gönderimi ve hesap açma izni) */
export async function hasClaimedSignupCode(db: Db, rawEmail: string, now: Date = new Date()): Promise<boolean> {
  const email = rawEmail.trim().toLowerCase();
  const [row] = await db
    .select({ id: signupCode.id })
    .from(signupCode)
    .where(and(eq(signupCode.claimedEmail, email), isNull(signupCode.usedAt), isNull(signupCode.revokedAt), gt(signupCode.expiresAt, now)))
    .limit(1);
  return !!row;
}

/**
 * Hesap açıldıktan sonra: adrese ayrılmış en eski geçerli kod kullanılmış sayılır, adres koddan silinir.
 * Aynı adrese birden çok kod ayrıldıysa diğerleri serbest bırakılır.
 */
export async function markSignupCodeUsed(db: Db, rawEmail: string, userId: string, now: Date = new Date()): Promise<boolean> {
  const email = rawEmail.trim().toLowerCase();
  const rows = await db
    .select({ id: signupCode.id })
    .from(signupCode)
    .where(and(eq(signupCode.claimedEmail, email), isNull(signupCode.usedAt), isNull(signupCode.revokedAt), gt(signupCode.expiresAt, now)))
    .orderBy(asc(signupCode.claimedAt));
  if (rows.length === 0) return false;
  const [first, ...rest] = rows;
  await db.update(signupCode).set({ usedBy: userId, usedAt: now, claimedEmail: null }).where(eq(signupCode.id, first.id));
  for (const r of rest) {
    await db.update(signupCode).set({ claimedEmail: null, claimedAt: null }).where(eq(signupCode.id, r.id));
  }
  return true;
}
