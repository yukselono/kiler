/**
 * Ayarlar sunucu işlemlerinin ortak yardımcıları (rota değildir: `_lib` özel klasör).
 */
import "server-only";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import type { z } from "zod";
import { UserError } from "@/lib/actions/result";
import { assertMember, HOUSEHOLD_COOKIE, type MemberContext, type Role } from "@/lib/dal";
import { todayInTz } from "@/lib/dates";
import { db } from "@/lib/db/client";
import { env } from "@/lib/env";
import { SharingError } from "@/lib/services/invites";
import { recomputeTargets } from "@/lib/services/targets";

/** Kaydetme işlemlerinin ortak dönüşü: hedefler yeniden hesaplanamadıysa uyarı. */
export interface SaveResult {
  id?: string;
  warning?: string;
}

export const RECOMPUTE_WARNING =
  "Kaydedildi, ancak öneriler yeniden hesaplanamadı. Plan sayfasını açtığınızda tekrar denenir.";

/**
 * Rol kontrolü + formun ait olduğu hane hâlâ etkin hane mi? (Başka sekmede hane değiştirildiyse yanlış haneye
 * yazmayı önler.)
 */
export async function assertHousehold(householdId: unknown, minRole: Role): Promise<MemberContext> {
  const ctx = await assertMember(minRole);
  if (typeof householdId !== "string" || householdId !== ctx.householdId) {
    throw new UserError("Etkin hane değişmiş. Sayfayı yenileyip tekrar deneyin.");
  }
  return ctx;
}

/** Zod doğrulaması: ilk hatayı alan yolu olmadan, Türkçe mesajıyla verir. */
export function parseInput<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const r = schema.safeParse(input);
  if (!r.success) throw new UserError(r.error.issues[0]?.message ?? "Girilen bilgiler geçersiz.");
  return r.data;
}

/** Paylaşım hatalarını kullanıcı mesajına çevirir. */
export async function sharing<T>(p: Promise<T>): Promise<T> {
  try {
    return await p;
  } catch (e) {
    if (e instanceof SharingError) throw new UserError(e.message);
    throw e;
  }
}

export function householdToday(ctx: MemberContext): string {
  return todayInTz(ctx.household.timezone);
}

/**
 * Hedefleri yeniden hesaplar. Kayıt zaten yapıldığı için hata kaydı geri almaz; uyarı döner.
 */
export async function recomputeAfterSave(ctx: MemberContext): Promise<string | undefined> {
  try {
    await recomputeTargets(db, ctx.householdId, { today: householdToday(ctx) });
    return undefined;
  } catch (err) {
    console.error("[ayarlar] hedefler yeniden hesaplanamadı", err);
    return RECOMPUTE_WARNING;
  }
}

const HOUSEHOLD_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: env.isProduction,
  path: "/",
  maxAge: 60 * 60 * 24 * 365,
};

/** Etkin haneyi değiştirir; daha önce ziyaret edilen sayfalar da yeni haneyle yenilenir. */
export async function setActiveHousehold(householdId: string | null) {
  const store = await cookies();
  if (householdId) store.set(HOUSEHOLD_COOKIE, householdId, HOUSEHOLD_COOKIE_OPTIONS);
  else store.delete(HOUSEHOLD_COOKIE);
  revalidatePath("/", "layout");
}
