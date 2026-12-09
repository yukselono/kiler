/**
 * Hesabı kalıcı olarak silme (KVKK md. 7 ve 11; SPEC §16).
 *
 * Onay: e-postaya gönderilen 6 haneli tek kullanımlık kod (10 dakika, 5 deneme) + hesabın e-posta adresinin
 * yazılması. Better Auth 1.7'nin `deleteUser` doğrulaması bağlantı (aynı tarayıcıda oturum ister; SPEC §18'deki
 * mobil sorun) ya da 32 karakterlik belirteçle çalıştığı için giriş akışıyla aynı biçimde kod kullanılır.
 *
 * Haneler:
 * - Kullanıcı hanenin tek üyesiyse hane tüm verisiyle silinir.
 * - Başka sahipler varsa yalnızca üyelik silinir.
 * - Tek sahip ama başka üyeler varsa silme engellenir: önce başka bir üye sahip yapılmalı (Ayarlar → Üyeler).
 *
 * Temizlik (tek işlemde): oturumlar, hesaplar, doğrulama kayıtları, e-posta eylem belirteçleri, uyarı teslim
 * kayıtları, kullanıcıya giden e-postaların gönderim kayıtları (email_log), kabul ettiği davetler (e-posta adresi
 * içerir) silinir; gönderdiği bekleyen davetler iptal edilir; kalan hanelerdeki denetim kaydı, lot ve alışveriş
 * listesi satırlarındaki kullanıcı kimliği boşaltılır.
 *
 * Next.js'e bağlı değildir (testler PGlite ile çalıştırır); oturum ve çerezler sunucu işleminde kapatılır.
 */
import { createHash, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { and, eq, gt, inArray, isNull, or, sql } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import {
  account,
  alertDelivery,
  auditLog,
  emailActionToken,
  emailLog,
  household,
  invite,
  listItem,
  lot,
  membership,
  session,
  user,
  verification,
} from "@/lib/db/schema";
import { deleteHousehold } from "./settings";

export const DELETE_CODE_LENGTH = 6;
export const DELETE_CODE_TTL_MS = 10 * 60_000;
/** Yeni kod istemek için en az bekleme */
export const DELETE_CODE_RESEND_MS = 60_000;
export const DELETE_CODE_MAX_ATTEMPTS = 5;

export type AccountDeletionErrorCode =
  | "sole_owner"
  | "cooldown"
  | "code_missing"
  | "code_expired"
  | "code_invalid"
  | "too_many_attempts"
  | "email_mismatch"
  | "not_found";

const MESSAGES: Record<Exclude<AccountDeletionErrorCode, "sole_owner" | "code_invalid">, string> = {
  cooldown: "Yeni kod istemeden önce bir dakika bekleyin.",
  code_missing: "Önce e-postanıza doğrulama kodu gönderin.",
  code_expired: "Kodun süresi dolmuş. Yeni kod isteyin.",
  too_many_attempts: "Çok fazla hatalı deneme yapıldı. Yeni kod isteyin.",
  email_mismatch: "Onay için hesabınızın e-posta adresini aynen yazın.",
  not_found: "Hesap bulunamadı.",
};

/** Kullanıcıya gösterilebilecek hesap silme hatası (sunucu işlemi UserError'a çevirir). */
export class AccountDeletionError extends Error {
  readonly code: AccountDeletionErrorCode;
  constructor(code: AccountDeletionErrorCode, message?: string) {
    super(message ?? (code in MESSAGES ? MESSAGES[code as keyof typeof MESSAGES] : "Hesap silinemedi."));
    this.name = "AccountDeletionError";
    this.code = code;
  }
}

/* ------------------------------------------------------------------ */
/* Plan: hangi haneler silinir, hangilerinden ayrılınır, ne engeller   */
/* ------------------------------------------------------------------ */

export interface HouseholdRef {
  id: string;
  name: string;
}

export interface AccountDeletionPlan {
  /** Kullanıcının tek üyesi olduğu haneler: tüm verisiyle silinir */
  deleteHouseholds: HouseholdRef[];
  /** Başka sahibi olan (ya da kullanıcının sahip olmadığı) haneler: yalnızca üyelik silinir */
  leaveHouseholds: HouseholdRef[];
  /** Kullanıcının tek sahibi olduğu ve başka üyesi olan haneler: silmeyi engeller */
  blocking: (HouseholdRef & { otherMembers: number })[];
}

export function soleOwnerMessage(blocking: AccountDeletionPlan["blocking"]): string {
  const names = blocking.map((b) => `“${b.name}”`).join(", ");
  return (
    `${names} ${blocking.length > 1 ? "hanelerinin" : "hanesinin"} tek sahibi sizsiniz ve hanede başka üyeler var. ` +
    "Hesabınızı silmeden önce Ayarlar'da bu haneye geçip Üyeler sayfasından başka bir üyeyi sahip yapın ya da haneyi silin."
  );
}

export async function planAccountDeletion(db: Db, userId: string, opts: { lock?: boolean } = {}): Promise<AccountDeletionPlan> {
  const mine = await db
    .select({ householdId: membership.householdId, role: membership.role, name: household.name, createdAt: membership.createdAt })
    .from(membership)
    .innerJoin(household, eq(household.id, membership.householdId))
    .where(eq(membership.userId, userId))
    .orderBy(membership.createdAt);
  const plan: AccountDeletionPlan = { deleteHouseholds: [], leaveHouseholds: [], blocking: [] };
  if (mine.length === 0) return plan;

  const ids = mine.map((m) => m.householdId);
  const q = db
    .select({ householdId: membership.householdId, userId: membership.userId, role: membership.role })
    .from(membership)
    .where(inArray(membership.householdId, ids));
  // İşlem içinde: aynı anda başka bir üyenin ayrılması ya da rol değişikliği planı bozmasın.
  const all = opts.lock ? await q.for("update") : await q;

  for (const m of mine) {
    const members = all.filter((r) => r.householdId === m.householdId);
    const others = members.filter((r) => r.userId !== userId);
    const otherOwners = others.filter((r) => r.role === "owner").length;
    const ref = { id: m.householdId, name: m.name };
    if (others.length === 0) plan.deleteHouseholds.push(ref);
    else if (m.role === "owner" && otherOwners === 0) plan.blocking.push({ ...ref, otherMembers: others.length });
    else plan.leaveHouseholds.push(ref);
  }
  return plan;
}

/* ------------------------------------------------------------------ */
/* Doğrulama kodu                                                      */
/* ------------------------------------------------------------------ */

export function deletionCodeIdentifier(userId: string): string {
  return `kiler-delete-account-${userId}`;
}

function hashCode(userId: string, code: string): string {
  return createHash("sha256").update(`${userId}:${code}`, "utf8").digest("hex");
}

function generateCode(): string {
  return String(randomInt(0, 10 ** DELETE_CODE_LENGTH)).padStart(DELETE_CODE_LENGTH, "0");
}

interface StoredCode {
  h: string;
  a: number;
}

function parseStored(value: string): StoredCode | null {
  try {
    const v = JSON.parse(value) as Partial<StoredCode>;
    return typeof v.h === "string" && typeof v.a === "number" ? { h: v.h, a: v.a } : null;
  } catch {
    return null;
  }
}

/** Kodu yalnızca rakamlara indirger (boşluk, tire vb. yapıştırma artıkları). */
export function normalizeCode(raw: string): string {
  return String(raw ?? "").replace(/\D/g, "");
}

/**
 * Yeni kod üretir ve (yalnızca özetini) saklar; önceki kod geçersiz olur. Düz kod e-postayla gönderilmek üzere döner.
 */
export async function issueDeletionCode(db: Db, userId: string, now: Date = new Date()): Promise<string> {
  const identifier = deletionCodeIdentifier(userId);
  const [existing] = await db.select().from(verification).where(eq(verification.identifier, identifier));
  if (existing && now.getTime() - existing.createdAt.getTime() < DELETE_CODE_RESEND_MS) {
    throw new AccountDeletionError("cooldown");
  }
  const code = generateCode();
  await db.transaction(async (tx) => {
    await tx.delete(verification).where(eq(verification.identifier, identifier));
    await tx.insert(verification).values({
      id: randomUUID(),
      identifier,
      value: JSON.stringify({ h: hashCode(userId, code), a: 0 } satisfies StoredCode),
      expiresAt: new Date(now.getTime() + DELETE_CODE_TTL_MS),
      createdAt: now,
      updatedAt: now,
    });
  });
  return code;
}

/** Gönderilemeyen kodu siler (bekleme süresine takılmadan yeniden denenebilsin). */
export async function discardDeletionCode(db: Db, userId: string) {
  await db.delete(verification).where(eq(verification.identifier, deletionCodeIdentifier(userId)));
}

/**
 * Kodu doğrular. Hatalı denemeler sayılır; sınır aşılınca kod silinir. Başarılı doğrulamada kod silinmez:
 * hesap silme işlemiyle aynı işlemde silinir (tek kullanımlık).
 */
export async function verifyDeletionCode(db: Db, userId: string, rawCode: string, now: Date = new Date()) {
  const identifier = deletionCodeIdentifier(userId);
  const [row] = await db.select().from(verification).where(eq(verification.identifier, identifier));
  if (!row) throw new AccountDeletionError("code_missing");
  if (row.expiresAt.getTime() <= now.getTime()) {
    await db.delete(verification).where(eq(verification.id, row.id));
    throw new AccountDeletionError("code_expired");
  }
  const stored = parseStored(row.value);
  if (!stored || stored.a >= DELETE_CODE_MAX_ATTEMPTS) {
    await db.delete(verification).where(eq(verification.id, row.id));
    throw new AccountDeletionError("too_many_attempts");
  }
  const code = normalizeCode(rawCode);
  const expected = Buffer.from(stored.h, "hex");
  const actual = Buffer.from(hashCode(userId, code), "hex");
  const ok = code.length === DELETE_CODE_LENGTH && expected.length === actual.length && timingSafeEqual(expected, actual);
  if (ok) return;

  const attempts = stored.a + 1;
  if (attempts >= DELETE_CODE_MAX_ATTEMPTS) {
    await db.delete(verification).where(eq(verification.id, row.id));
    throw new AccountDeletionError("too_many_attempts");
  }
  await db
    .update(verification)
    .set({ value: JSON.stringify({ h: stored.h, a: attempts } satisfies StoredCode), updatedAt: now })
    .where(eq(verification.id, row.id));
  const left = DELETE_CODE_MAX_ATTEMPTS - attempts;
  throw new AccountDeletionError("code_invalid", `Kod hatalı. ${left} deneme hakkınız kaldı.`);
}

/** E-posta karşılaştırması: baştaki/sondaki boşluk ve büyük/küçük harf önemsiz. */
export function emailMatches(typed: string, email: string): boolean {
  const norm = (s: string) => String(s ?? "").trim().toLowerCase();
  return norm(typed) !== "" && norm(typed) === norm(email);
}

/* ------------------------------------------------------------------ */
/* Silme                                                               */
/* ------------------------------------------------------------------ */

export interface AccountDeletionResult {
  deletedHouseholds: number;
  leftHouseholds: number;
}

/** Better Auth e-posta kodu kayıtlarının adları (`${tür}-otp-${e-posta}`) */
const OTP_TYPES = ["sign-in", "email-verification", "forget-password"] as const;

/**
 * Hesabı ve kişisel verisini siler (doğrulama yapılmış olmalı: bkz. deleteAccountWithCode).
 * Tek sahibi olduğu, başka üyesi olan bir hane varsa hiçbir şey silinmeden hata verir.
 */
export async function deleteAccount(db: Db, userId: string, now: Date = new Date()): Promise<AccountDeletionResult> {
  return db.transaction(async (tx) => {
    const [u] = await tx.select({ id: user.id, email: user.email }).from(user).where(eq(user.id, userId)).for("update");
    if (!u) throw new AccountDeletionError("not_found");
    const email = u.email.trim().toLowerCase();

    const plan = await planAccountDeletion(tx, userId, { lock: true });
    if (plan.blocking.length > 0) throw new AccountDeletionError("sole_owner", soleOwnerMessage(plan.blocking));

    // Haneler: tek üyesi olunan haneler silinir, diğerlerinden ayrılınır.
    for (const h of plan.deleteHouseholds) await deleteHousehold(tx, h.id);
    if (plan.leaveHouseholds.length) {
      await tx
        .delete(membership)
        .where(and(eq(membership.userId, userId), inArray(membership.householdId, plan.leaveHouseholds.map((h) => h.id))));
    }

    // Davetler: gönderdiği bekleyen davetler iptal; kabul ettiği davetler (e-posta adresini içerir) silinir.
    await tx
      .update(invite)
      .set({ expiresAt: now })
      .where(and(eq(invite.invitedBy, userId), isNull(invite.acceptedAt), gt(invite.expiresAt, now)));
    await tx.delete(invite).where(eq(invite.acceptedBy, userId));

    // Kalan hanelerde kullanıcı kimliği: denetim kaydı, lot ve alışveriş listesi (yabancı anahtarsız sütunlar).
    await tx.update(auditLog).set({ userId: null }).where(eq(auditLog.userId, userId));
    await tx.update(lot).set({ createdBy: null }).where(eq(lot.createdBy, userId));
    await tx.update(lot).set({ updatedBy: null }).where(eq(lot.updatedBy, userId));
    await tx.update(listItem).set({ createdBy: null }).where(eq(listItem.createdBy, userId));
    await tx.update(listItem).set({ checkedBy: null }).where(eq(listItem.checkedBy, userId));
    await tx.update(household).set({ healthConsentBy: null }).where(eq(household.healthConsentBy, userId));

    // Bildirim ve e-posta kayıtları
    await tx.delete(alertDelivery).where(eq(alertDelivery.userId, userId));
    await tx.delete(emailActionToken).where(eq(emailActionToken.userId, userId));
    await tx.delete(emailLog).where(sql`lower(${emailLog.to}) = ${email}`);

    // Better Auth: doğrulama kayıtları (giriş kodları, e-posta değişikliği, hesap silme), oturumlar, hesaplar
    await tx
      .delete(verification)
      .where(
        or(
          inArray(verification.identifier, [...OTP_TYPES.map((t) => `${t}-otp-${email}`), deletionCodeIdentifier(userId)]),
          sql`starts_with(${verification.identifier}, ${`change-email-otp-${userId}:`})`,
          eq(verification.value, userId),
        ),
      );
    await tx.delete(session).where(eq(session.userId, userId));
    await tx.delete(account).where(eq(account.userId, userId));
    await tx.delete(user).where(eq(user.id, userId));

    return { deletedHouseholds: plan.deleteHouseholds.length, leftHouseholds: plan.leaveHouseholds.length };
  });
}

/**
 * Sunucu işleminin kullandığı tam akış: e-posta onayı → kod doğrulama → silme.
 * E-posta uyuşmazlığı deneme hakkından düşmez; hatalı kod düşer.
 */
export async function deleteAccountWithCode(
  db: Db,
  input: { userId: string; email: string; code: string; confirmEmail: string; now?: Date },
): Promise<AccountDeletionResult> {
  const now = input.now ?? new Date();
  if (!emailMatches(input.confirmEmail, input.email)) throw new AccountDeletionError("email_mismatch");
  // Engel varsa kod harcanmadan söylenir.
  const plan = await planAccountDeletion(db, input.userId);
  if (plan.blocking.length > 0) throw new AccountDeletionError("sole_owner", soleOwnerMessage(plan.blocking));
  await verifyDeletionCode(db, input.userId, input.code, now);
  return deleteAccount(db, input.userId, now);
}
