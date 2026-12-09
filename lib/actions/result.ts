import { unstable_rethrow } from "next/navigation";
import { ZodError } from "zod";
import { AuthError } from "@/lib/dal";

export type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

/** Sunucu işlemlerini sarmalar: hataları kullanıcıya gösterilebilir mesaja çevirir. */
export async function runAction<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    const data = await fn();
    return { ok: true, data };
  } catch (err) {
    unstable_rethrow(err);
    if (err instanceof AuthError) return { ok: false, error: err.message };
    if (err instanceof ZodError) {
      const first = err.issues[0];
      return { ok: false, error: first ? `${first.path.join(".")}: ${first.message}` : "Geçersiz giriş." };
    }
    if (err instanceof UserError) return { ok: false, error: err.message };
    console.error("[action]", err);
    return { ok: false, error: "Beklenmeyen bir hata oluştu." };
  }
}

/** Kullanıcıya olduğu gibi gösterilebilecek hata. */
export class UserError extends Error {}
