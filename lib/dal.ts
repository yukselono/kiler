/**
 * Veri erişim katmanı: oturum, hane üyeliği ve rol kontrolleri (SPEC §12, §16).
 * Her sunucu işlemi ve route bu yardımcılarla kullanıcının o haneye üyeliğini ve rolünü doğrular.
 */
import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db/client";
import { type Household, household, membership } from "@/lib/db/schema";
import { type NotifySettings, resolveNotify } from "@/lib/notify";
import { isSuperadmin } from "@/lib/security/superadmin";

export const HOUSEHOLD_COOKIE = "kiler_hh";
export type Role = "owner" | "editor" | "viewer";
const roleRank: Record<Role, number> = { viewer: 0, editor: 1, owner: 2 };

export class AuthError extends Error {
  constructor(
    message: string,
    public status: 401 | 403 = 403,
  ) {
    super(message);
  }
}

export interface SessionUser {
  id: string;
  email: string;
  name: string;
}

export interface MemberContext {
  user: SessionUser;
  household: Household;
  householdId: string;
  role: Role;
  notify: NotifySettings;
}

export const getSession = cache(async () => {
  return auth.api.getSession({ headers: await headers() });
});

/** Oturum açmış kullanıcı ya da null. */
export const getCurrentUser = cache(async (): Promise<SessionUser | null> => {
  const s = await getSession();
  if (!s) return null;
  return { id: s.user.id, email: s.user.email, name: s.user.name };
});

/** Sayfalar için: oturum yoksa /giris'e yönlendirir. */
export async function requireUser(next?: string): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect(next ? `/giris?next=${encodeURIComponent(next)}` : "/giris");
  return user;
}

export const getMemberships = cache(async (userId: string) => {
  return db
    .select({ membership, household })
    .from(membership)
    .innerJoin(household, eq(household.id, membership.householdId))
    .where(eq(membership.userId, userId))
    .orderBy(asc(membership.createdAt));
});

async function resolveMembership(userId: string) {
  const rows = await getMemberships(userId);
  if (rows.length === 0) return null;
  const preferred = (await cookies()).get(HOUSEHOLD_COOKIE)?.value;
  return rows.find((r) => r.household.id === preferred) ?? rows[0];
}

function toContext(user: SessionUser, row: NonNullable<Awaited<ReturnType<typeof resolveMembership>>>): MemberContext {
  return {
    user,
    household: row.household,
    householdId: row.household.id,
    role: row.membership.role,
    notify: resolveNotify(row.membership.notify),
  };
}

/** Sayfalar için: üye değilse karşılama ekranına yönlendirir. */
export async function requireMember(next?: string): Promise<MemberContext> {
  const user = await requireUser(next);
  const row = await resolveMembership(user.id);
  if (!row) redirect("/kurulum");
  return toContext(user, row);
}

/** Sunucu işlemleri ve route'lar için: yönlendirme yerine hata fırlatır. */
export async function assertMember(minRole: Role = "viewer"): Promise<MemberContext> {
  const user = await getCurrentUser();
  if (!user) throw new AuthError("Oturum açmanız gerekiyor.", 401);
  const row = await resolveMembership(user.id);
  if (!row) throw new AuthError("Bir haneye üye değilsiniz.", 403);
  const ctx = toContext(user, row);
  if (roleRank[ctx.role] < roleRank[minRole]) {
    throw new AuthError(minRole === "owner" ? "Bu işlemi yalnızca hane sahibi yapabilir." : "İzleyiciler değişiklik yapamaz.");
  }
  return ctx;
}

/** Süper yönetici (SUPERADMIN_EMAILS) değilse 403. Davet kodu işlemleri için. */
export async function assertSuperadmin(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) throw new AuthError("Oturum açmanız gerekiyor.", 401);
  if (!isSuperadmin(user.email)) throw new AuthError("Bu işlemi yalnızca yönetici yapabilir.");
  return user;
}

export function canWrite(role: Role) {
  return roleRank[role] >= roleRank.editor;
}

/** Kullanıcının belirli bir haneye üyeliğini doğrular (ör. çoklu hane arasında geçiş). */
export async function getMembershipFor(userId: string, householdId: string) {
  const [row] = await db
    .select()
    .from(membership)
    .where(and(eq(membership.userId, userId), eq(membership.householdId, householdId)));
  return row ?? null;
}
