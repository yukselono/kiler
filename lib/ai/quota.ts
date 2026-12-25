/**
 * Yapay zekâ özelliklerinin açık olup olmadığı ve kullanım sınırları (maliyet denetimi).
 *
 * - `ANTHROPIC_API_KEY` tanımlı değilse özellik görünmez.
 * - Hane başına son 24 saatte en çok `AI_HOUSEHOLD_DAILY_LIMIT` (varsayılan 30) okuma.
 * - Tüm haneler için son 24 saatte en çok `AI_DAILY_CAP` (varsayılan 150) okuma.
 * - Kullanıcı başına dakikada 6 istek (lib/security/rate-limit.ts, çift dokunuş ve döngülere karşı).
 *
 * Next.js'e bağlı değildir.
 */
import { and, count, eq, gt } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { aiUsage } from "@/lib/db/schema";

type Env = Record<string, string | undefined>;

export const AI_HOUSEHOLD_DAILY_DEFAULT = 30;
export const AI_DAILY_CAP_DEFAULT = 150;
const DAY_MS = 86_400_000;

export function aiEnabled(env: Env = process.env): boolean {
  return !!env.ANTHROPIC_API_KEY?.trim();
}

function positiveInt(raw: string | undefined, fallback: number): number {
  const n = Number(raw?.trim());
  return raw?.trim() && Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
}

export function aiHouseholdDailyLimit(env: Env = process.env): number {
  return positiveInt(env.AI_HOUSEHOLD_DAILY_LIMIT, AI_HOUSEHOLD_DAILY_DEFAULT);
}

export function aiDailyCap(env: Env = process.env): number {
  return positiveInt(env.AI_DAILY_CAP, AI_DAILY_CAP_DEFAULT);
}

export type AiQuota = { ok: true; remaining: number } | { ok: false; reason: "household" | "global" };

/** Bu hane şimdi bir okuma daha yapabilir mi? (sayım: son 24 saat, başarısız denemeler dahil) */
export async function checkAiQuota(db: Db, householdId: string, now: Date = new Date(), env: Env = process.env): Promise<AiQuota> {
  const since = new Date(now.getTime() - DAY_MS);
  const [hh] = await db
    .select({ n: count() })
    .from(aiUsage)
    .where(and(eq(aiUsage.householdId, householdId), gt(aiUsage.createdAt, since)));
  const limit = aiHouseholdDailyLimit(env);
  if ((hh?.n ?? 0) >= limit) return { ok: false, reason: "household" };
  const [all] = await db.select({ n: count() }).from(aiUsage).where(gt(aiUsage.createdAt, since));
  if ((all?.n ?? 0) >= aiDailyCap(env)) return { ok: false, reason: "global" };
  return { ok: true, remaining: limit - (hh?.n ?? 0) };
}

export async function recordAiUsage(
  db: Db,
  row: { householdId: string; userId: string; kind?: "label" | "receipt" | "paste" | "food" | "lookup" | "link"; model: string; inputTokens: number; outputTokens: number; ok: boolean },
  now: Date = new Date(),
) {
  await db.insert(aiUsage).values({ ...row, kind: row.kind ?? "label", createdAt: now });
}
