/**
 * Hane paylaşımı (SPEC §5.12): e-posta davetleri ve üye rolleri.
 *
 * - Davet token'ı yalnızca e-postadaki bağlantıda bulunur; veritabanında SHA-256 özeti saklanır (SPEC §16).
 * - Davet 7 gün geçerlidir ve tek kullanımlıktır. İptal ve yeniden gönderim eski daveti hemen geçersiz kılar.
 * - Hanede her zaman en az bir sahip kalır.
 * - Davet yalnızca davet edilen e-posta adresiyle giriş yapmış kullanıcı tarafından kabul edilebilir.
 * - Kötüye kullanıma karşı: hane başına ve davet eden kişi başına (tüm haneler) günlük davet sınırı;
 *   kullanıcı başına sahip olunabilecek hane sayısı sınırlı.
 *
 * Fonksiyonlar Next.js'e bağlı değildir (testler PGlite ile çalıştırır); yetki kontrolü sunucu işlemlerinde
 * yapılır (lib/dal.ts → assertMember).
 */
import { createHash, randomBytes } from "node:crypto";
import { and, asc, count, desc, eq, gt, gte, isNull, lt, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/lib/db/client";
import { household, invite, membership, user } from "@/lib/db/schema";

export const INVITE_TTL_DAYS = 7;
/** Bir hanenin 24 saatte oluşturabileceği en fazla davet (kötüye kullanıma karşı). */
export const INVITE_DAILY_LIMIT = 20;
/** Bir kullanıcının 24 saatte (tüm hanelerinden) gönderebileceği en fazla davet. */
export const INVITE_DAILY_LIMIT_PER_USER = 20;
/** Bir kullanıcının sahibi olabileceği en fazla hane. */
export const MAX_OWNED_HOUSEHOLDS = 5;
/** Davet e-postasının sabit konusu: kullanıcı metni içermez (oltalama ve spam süzgeçlerine karşı). */
export const INVITE_EMAIL_SUBJECT = "Kiler'de bir haneye davet edildiniz";
/** Kabul edilmemiş davetler (ve içindeki e-posta adresi) süresi dolduktan bu kadar gün sonra silinir (asgari veri). */
export const INVITE_RETENTION_DAYS = 30;
const DAY_MS = 86_400_000;

export type MemberRole = "owner" | "editor" | "viewer";
export type InviteRole = "editor" | "viewer";

export type SharingErrorCode =
  | "invalid"
  | "expired"
  | "used"
  | "already_member"
  | "rate_limited"
  | "rate_limited_user"
  | "email_mismatch"
  | "household_limit"
  | "invite_not_found"
  | "not_member"
  | "last_owner"
  | "sole_owner_leave";

const MESSAGES: Record<SharingErrorCode, string> = {
  invalid: "Davet bağlantısı geçersiz. Bağlantıyı e-postadan eksiksiz açtığınızdan emin olun.",
  expired: "Bu davetin süresi dolmuş ya da davet iptal edilmiş. Hane sahibinden yeni bir davet isteyin.",
  used: "Bu davet daha önce kullanılmış. Hane sahibinden yeni bir davet isteyin.",
  already_member: "Bu e-posta adresi zaten hanenin üyesi.",
  rate_limited: "Son 24 saatte çok fazla davet gönderildi. Daha sonra tekrar deneyin.",
  rate_limited_user: "Son 24 saatte çok fazla davet gönderdiniz. Daha sonra tekrar deneyin.",
  email_mismatch:
    "Bu davet başka bir e-posta adresine gönderildi. Çıkış yapıp davetin gönderildiği adresle giriş yapın.",
  household_limit: `En fazla ${MAX_OWNED_HOUSEHOLDS} haneye sahip olabilirsiniz. Yeni hane oluşturmak için önce birini silin.`,
  invite_not_found: "Davet bulunamadı ya da artık geçerli değil.",
  not_member: "Üye bulunamadı.",
  last_owner: "Hanede en az bir sahip kalmalı. Önce başka bir üyeyi sahip yapın.",
  sole_owner_leave:
    "Hanenin tek sahibi sizsiniz. Ayrılmadan önce başka bir üyeyi sahip yapın ya da haneyi silin.",
};

/** Kullanıcıya gösterilebilecek paylaşım hatası (sunucu işlemleri UserError'a çevirir). */
export class SharingError extends Error {
  readonly code: SharingErrorCode;
  constructor(code: SharingErrorCode, message: string = MESSAGES[code]) {
    super(message);
    this.name = "SharingError";
    this.code = code;
  }
}

/* ------------------------------------------------------------------ */
/* Token                                                               */
/* ------------------------------------------------------------------ */

/** 256 bit rastgele, URL'de güvenli token (43 karakter). */
export function generateInviteToken(): string {
  return randomBytes(32).toString("base64url");
}

/** Veritabanında yalnızca bu özet saklanır. */
export function hashInviteToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/** Veritabanına gitmeden önce kaba biçim kontrolü. */
export function looksLikeInviteToken(token: string): boolean {
  return /^[A-Za-z0-9_-]{32,128}$/.test(token);
}

export function inviteUrl(appUrl: string, token: string): string {
  return `${appUrl.replace(/\/$/, "")}/davet/${token}`;
}

export const inviteEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, "E-posta adresi çok uzun.")
  .pipe(z.email("Geçerli bir e-posta adresi girin."));

export const inviteInputSchema = z.object({
  email: inviteEmailSchema,
  role: z.enum(["editor", "viewer"], { error: "Rol düzenleyici ya da izleyici olmalı." }),
});
export type InviteInput = z.input<typeof inviteInputSchema>;

/** Davet sayfasında başka hesapla giriş yapana gösterilecek adres: "me•••@example.com". */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  if (at <= 0) return "•••";
  const local = email.slice(0, at);
  return `${local.slice(0, Math.min(2, local.length - 1) || 1)}•••${email.slice(at)}`;
}

/** Kullanıcının görünen adı: ad yoksa e-posta. */
export function displayName(u: { name?: string | null; email?: string | null }): string {
  return u.name?.trim() || u.email || "Bir hane üyesi";
}

/* ------------------------------------------------------------------ */
/* Davet oluşturma, önizleme, kabul, iptal                             */
/* ------------------------------------------------------------------ */

export interface CreateInviteInput {
  householdId: string;
  email: string;
  role: InviteRole;
  invitedBy: string | null;
  now?: Date;
}

export async function createInvite(db: Db, input: CreateInviteInput) {
  const { email, role } = inviteInputSchema.parse({ email: input.email, role: input.role });
  const now = input.now ?? new Date();
  const householdId = input.householdId;

  const [member] = await db
    .select({ userId: membership.userId })
    .from(membership)
    .innerJoin(user, eq(user.id, membership.userId))
    .where(and(eq(membership.householdId, householdId), sql`lower(${user.email}) = ${email}`));
  if (member) throw new SharingError("already_member");

  const [{ recent }] = await db
    .select({ recent: count() })
    .from(invite)
    .where(and(eq(invite.householdId, householdId), gte(invite.createdAt, new Date(now.getTime() - DAY_MS))));
  if (recent >= INVITE_DAILY_LIMIT) throw new SharingError("rate_limited");
  if (input.invitedBy) {
    const [{ sent }] = await db
      .select({ sent: count() })
      .from(invite)
      .where(and(eq(invite.invitedBy, input.invitedBy), gte(invite.createdAt, new Date(now.getTime() - DAY_MS))));
    if (sent >= INVITE_DAILY_LIMIT_PER_USER) throw new SharingError("rate_limited_user");
  }

  const token = generateInviteToken();
  const created = await db.transaction(async (tx) => {
    // Aynı adrese bekleyen eski davet varsa geçersiz olur: yalnızca en son gönderilen bağlantı çalışır.
    await tx
      .update(invite)
      .set({ expiresAt: now })
      .where(
        and(
          eq(invite.householdId, householdId),
          eq(invite.email, email),
          isNull(invite.acceptedAt),
          gt(invite.expiresAt, now),
        ),
      );
    // Asgari veri: çoktan geçersiz olmuş, kabul edilmemiş davetleri (e-posta adresiyle birlikte) sil.
    await tx
      .delete(invite)
      .where(
        and(
          eq(invite.householdId, householdId),
          isNull(invite.acceptedAt),
          lt(invite.expiresAt, new Date(now.getTime() - INVITE_RETENTION_DAYS * DAY_MS)),
        ),
      );
    const [row] = await tx
      .insert(invite)
      .values({
        householdId,
        email,
        role,
        tokenHash: hashInviteToken(token),
        expiresAt: new Date(now.getTime() + INVITE_TTL_DAYS * DAY_MS),
        invitedBy: input.invitedBy,
        createdAt: now,
      })
      .returning();
    return row;
  });
  return { token, invite: created };
}

export type InviteStatus = "valid" | "expired" | "used" | "invalid";

export interface InvitePreview {
  status: InviteStatus;
  householdId?: string;
  householdName?: string;
  role?: InviteRole;
  email?: string;
  inviterName?: string;
  expiresAt?: Date;
  /** Görüntüleyen kullanıcı bu hanenin zaten üyesi (rolüyle) */
  memberRole?: MemberRole | null;
  /** Davet bu kullanıcı tarafından kabul edilmiş */
  acceptedByViewer?: boolean;
}

/** Davet sayfası için salt okunur önizleme (yan etkisi yok: e-posta tarayıcıları bağlantıyı açabilir). */
export async function getInvitePreview(
  db: Db,
  token: string,
  opts: { userId?: string; now?: Date } = {},
): Promise<InvitePreview> {
  if (!looksLikeInviteToken(token)) return { status: "invalid" };
  const now = opts.now ?? new Date();
  const [row] = await db
    .select({
      invite,
      householdName: household.name,
      inviterName: user.name,
      inviterEmail: user.email,
    })
    .from(invite)
    .innerJoin(household, eq(household.id, invite.householdId))
    .leftJoin(user, eq(user.id, invite.invitedBy))
    .where(eq(invite.tokenHash, hashInviteToken(token)));
  if (!row) return { status: "invalid" };

  let memberRole: MemberRole | null = null;
  if (opts.userId) {
    const [m] = await db
      .select({ role: membership.role })
      .from(membership)
      .where(and(eq(membership.householdId, row.invite.householdId), eq(membership.userId, opts.userId)));
    memberRole = m?.role ?? null;
  }
  const inv = row.invite;
  const status: InviteStatus = inv.acceptedAt ? "used" : inv.expiresAt.getTime() <= now.getTime() ? "expired" : "valid";
  return {
    status,
    householdId: inv.householdId,
    householdName: row.householdName,
    role: inv.role,
    email: inv.email,
    inviterName: row.inviterName != null || row.inviterEmail != null
      ? displayName({ name: row.inviterName, email: row.inviterEmail })
      : undefined,
    expiresAt: inv.expiresAt,
    memberRole,
    acceptedByViewer: !!opts.userId && inv.acceptedBy === opts.userId,
  };
}

export interface AcceptInviteResult {
  householdId: string;
  role: MemberRole;
  /** Kullanıcı zaten üyeydi; rolü değişmedi */
  alreadyMember: boolean;
}

/**
 * Daveti kabul eder: üyelik oluşturulur, davet kullanıldı olarak işaretlenir (tek kullanımlık).
 * Kullanıcının e-postası davet edilen adresle aynı olmalı (büyük/küçük harf önemsiz).
 * Zaten üye olan kullanıcının rolü değişmez (sahip düşürülmez).
 */
export async function acceptInvite(
  db: Db,
  input: { token: string; userId: string; now?: Date },
): Promise<AcceptInviteResult> {
  if (!looksLikeInviteToken(input.token)) throw new SharingError("invalid");
  const now = input.now ?? new Date();
  const tokenHash = hashInviteToken(input.token);
  return db.transaction(async (tx) => {
    const [inv] = await tx.select().from(invite).where(eq(invite.tokenHash, tokenHash)).for("update");
    if (!inv) throw new SharingError("invalid");
    const [existing] = await tx
      .select({ role: membership.role })
      .from(membership)
      .where(and(eq(membership.householdId, inv.householdId), eq(membership.userId, input.userId)));

    if (inv.acceptedAt) {
      // Aynı kişinin ikinci tıklaması: zararsız, haneye yönlendirilir.
      if (inv.acceptedBy === input.userId && existing) {
        return { householdId: inv.householdId, role: existing.role, alreadyMember: true };
      }
      throw new SharingError("used");
    }
    if (inv.expiresAt.getTime() <= now.getTime()) throw new SharingError("expired");
    // Davet yalnızca gönderildiği adresin sahibine: bağlantı başkasına iletilse de başka hesap katılamaz.
    const [viewer] = await tx.select({ email: user.email }).from(user).where(eq(user.id, input.userId));
    if (!viewer || viewer.email.trim().toLowerCase() !== inv.email.trim().toLowerCase()) {
      throw new SharingError("email_mismatch");
    }

    if (!existing) {
      await tx
        .insert(membership)
        .values({ householdId: inv.householdId, userId: input.userId, role: inv.role })
        .onConflictDoNothing();
    }
    await tx.update(invite).set({ acceptedAt: now, acceptedBy: input.userId }).where(eq(invite.id, inv.id));
    return { householdId: inv.householdId, role: existing?.role ?? inv.role, alreadyMember: !!existing };
  });
}

export interface PendingInvite {
  id: string;
  email: string;
  role: InviteRole;
  expiresAt: Date;
  createdAt: Date;
  invitedByName: string | null;
}

/** Bekleyen (kabul edilmemiş, süresi dolmamış) davetler. */
export async function listPendingInvites(db: Db, householdId: string, now: Date = new Date()): Promise<PendingInvite[]> {
  const rows = await db
    .select({
      id: invite.id,
      email: invite.email,
      role: invite.role,
      expiresAt: invite.expiresAt,
      createdAt: invite.createdAt,
      inviterName: user.name,
      inviterEmail: user.email,
    })
    .from(invite)
    .leftJoin(user, eq(user.id, invite.invitedBy))
    .where(and(eq(invite.householdId, householdId), isNull(invite.acceptedAt), gt(invite.expiresAt, now)))
    .orderBy(desc(invite.createdAt));
  return rows.map(({ inviterName, inviterEmail, ...r }) => ({
    ...r,
    invitedByName: inviterName != null || inviterEmail != null ? displayName({ name: inviterName, email: inviterEmail }) : null,
  }));
}

/** Daveti iptal eder: bağlantı hemen geçersiz olur (kayıt saklama süresi sonunda silinir). */
export async function revokeInvite(db: Db, householdId: string, inviteId: string, now: Date = new Date()) {
  const rows = await db
    .update(invite)
    .set({ expiresAt: now })
    .where(
      and(
        eq(invite.id, inviteId),
        eq(invite.householdId, householdId),
        isNull(invite.acceptedAt),
        gt(invite.expiresAt, now),
      ),
    )
    .returning({ id: invite.id });
  if (rows.length === 0) throw new SharingError("invite_not_found");
}

/* ------------------------------------------------------------------ */
/* Üyeler ve roller                                                    */
/* ------------------------------------------------------------------ */

export interface MemberRow {
  userId: string;
  email: string;
  name: string;
  role: MemberRole;
  joinedAt: Date;
}

const roleOrder: Record<MemberRole, number> = { owner: 0, editor: 1, viewer: 2 };

export async function listMembers(db: Db, householdId: string): Promise<MemberRow[]> {
  const rows = await db
    .select({
      userId: membership.userId,
      role: membership.role,
      joinedAt: membership.createdAt,
      email: user.email,
      name: user.name,
    })
    .from(membership)
    .innerJoin(user, eq(user.id, membership.userId))
    .where(eq(membership.householdId, householdId))
    .orderBy(asc(membership.createdAt));
  return rows.sort((a, b) => roleOrder[a.role] - roleOrder[b.role]);
}

async function lockMembers(tx: Db, householdId: string) {
  return tx
    .select({ userId: membership.userId, role: membership.role })
    .from(membership)
    .where(eq(membership.householdId, householdId))
    .for("update");
}

/** Rol değiştirir. Son sahip başka bir role düşürülemez. */
export async function changeMemberRole(db: Db, householdId: string, userId: string, role: MemberRole) {
  await db.transaction(async (tx) => {
    const members = await lockMembers(tx, householdId);
    const target = members.find((m) => m.userId === userId);
    if (!target) throw new SharingError("not_member");
    if (target.role === role) return;
    const owners = members.filter((m) => m.role === "owner").length;
    if (target.role === "owner" && owners <= 1) throw new SharingError("last_owner");
    await tx
      .update(membership)
      .set({ role })
      .where(and(eq(membership.householdId, householdId), eq(membership.userId, userId)));
  });
}

/**
 * Üyeyi haneden çıkarır (ya da `self` ile kullanıcı kendisi ayrılır). Son sahip çıkarılamaz.
 */
export async function removeMember(db: Db, householdId: string, userId: string, opts: { self?: boolean } = {}) {
  await db.transaction(async (tx) => {
    const members = await lockMembers(tx, householdId);
    const target = members.find((m) => m.userId === userId);
    if (!target) throw new SharingError("not_member");
    const owners = members.filter((m) => m.role === "owner").length;
    if (target.role === "owner" && owners <= 1) {
      throw new SharingError(opts.self ? "sole_owner_leave" : "last_owner");
    }
    await tx
      .delete(membership)
      .where(and(eq(membership.householdId, householdId), eq(membership.userId, userId)));
  });
}

/** Kullanıcı hanenin tek sahibi mi? (Haneden ayrılma düğmesi için.) */
export function isSoleOwner(members: Pick<MemberRow, "userId" | "role">[], userId: string): boolean {
  const owners = members.filter((m) => m.role === "owner");
  return owners.length === 1 && owners[0].userId === userId;
}

/** Davet e-postası için davet edenin güncel adı (oturum önbelleğinden değil, veritabanından). */
export async function getUserDisplayName(db: Db, userId: string): Promise<string> {
  const [u] = await db.select({ name: user.name, email: user.email }).from(user).where(eq(user.id, userId));
  return displayName(u ?? {});
}

/* ------------------------------------------------------------------ */
/* Hane sayısı sınırı                                                  */
/* ------------------------------------------------------------------ */

/** Kullanıcının sahibi olduğu hane sayısı. */
export async function countOwnedHouseholds(db: Db, userId: string): Promise<number> {
  const [{ n }] = await db
    .select({ n: count() })
    .from(membership)
    .where(and(eq(membership.userId, userId), eq(membership.role, "owner")));
  return n;
}

/** Yeni hane oluşturmadan önce: sınır dolduysa `household_limit` hatası. */
export async function assertCanCreateHousehold(db: Db, userId: string): Promise<void> {
  if ((await countOwnedHouseholds(db, userId)) >= MAX_OWNED_HOUSEHOLDS) throw new SharingError("household_limit");
}
