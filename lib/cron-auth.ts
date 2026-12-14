import { timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";

/** Zamanlanmış işler: `Authorization: Bearer ${CRON_SECRET}` (Vercel Cron/Schedules, GitHub Actions). */
export function cronAuthorized(req: Request): boolean {
  const secret = env.cronSecret;
  if (!secret) return false;
  const a = Buffer.from(req.headers.get("authorization") ?? "");
  const b = Buffer.from(`Bearer ${secret}`);
  return a.length === b.length && timingSafeEqual(a, b);
}
