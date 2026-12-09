/**
 * Uygulamanın kendi istek sınırları (Better Auth dışındaki uç noktalar): `app_rate_limit` tablosunda,
 * anahtar başına tek satır, sabit pencere. Sayma tek bir `insert … on conflict do update` ile yapılır;
 * eşzamanlı isteklerde de atomiktir ve sunucusuz örnekler arasında ortaktır.
 *
 * Next.js'e bağlı değildir (testler PGlite ile çalıştırır).
 */
import { sql } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { appRateLimit } from "@/lib/db/schema";

export interface RateRule {
  /** Pencere süresi (ms) */
  windowMs: number;
  /** Pencere içinde izin verilen en fazla istek */
  max: number;
}

export interface RateResult {
  allowed: boolean;
  count: number;
  /** Pencerenin sıfırlanacağı an */
  resetAt: Date;
}

/** Sayacı bir artırır (pencere dolduysa sıfırdan başlatır) ve isteğe izin verilip verilmediğini döner. */
export async function consumeRateLimit(db: Db, key: string, rule: RateRule, now: Date = new Date()): Promise<RateResult> {
  const cutoff = new Date(now.getTime() - rule.windowMs).toISOString();
  const nowIso = now.toISOString();
  // ON CONFLICT içindeki SET ifadeleri satırın eski değerlerini görür: iki CASE aynı kararı verir.
  const expired = sql`${appRateLimit.windowStart} <= ${cutoff}::timestamptz`;
  const [row] = await db
    .insert(appRateLimit)
    .values({ key, windowStart: now, count: 1 })
    .onConflictDoUpdate({
      target: appRateLimit.key,
      set: {
        count: sql`case when ${expired} then 1 else ${appRateLimit.count} + 1 end`,
        windowStart: sql`case when ${expired} then ${nowIso}::timestamptz else ${appRateLimit.windowStart} end`,
      },
    })
    .returning({ count: appRateLimit.count, windowStart: appRateLimit.windowStart });
  return {
    allowed: row.count <= rule.max,
    count: row.count,
    resetAt: new Date(row.windowStart.getTime() + rule.windowMs),
  };
}

/**
 * Birden çok kuralı (ör. dakikalık ve günlük) birlikte uygular. Hepsi sayılır; biri aşıldıysa izin yoktur.
 * `retryAfterS`: en geç sıfırlanacak aşılmış pencereye kalan saniye.
 */
export async function consumeRateLimits(
  db: Db,
  rules: { key: string; rule: RateRule }[],
  now: Date = new Date(),
): Promise<{ allowed: boolean; retryAfterS: number }> {
  let allowed = true;
  let retryAt = now.getTime();
  for (const { key, rule } of rules) {
    const r = await consumeRateLimit(db, key, rule, now);
    if (!r.allowed) {
      allowed = false;
      retryAt = Math.max(retryAt, r.resetAt.getTime());
    }
  }
  return { allowed, retryAfterS: Math.max(1, Math.ceil((retryAt - now.getTime()) / 1000)) };
}

/** Barkod araması: kullanıcı başına dakikada 60, günde 500. */
export const BARCODE_RATE_RULES = {
  minute: { windowMs: 60_000, max: 60 },
  day: { windowMs: 86_400_000, max: 500 },
} as const satisfies Record<string, RateRule>;

export function consumeBarcodeLimit(db: Db, userId: string, now: Date = new Date()) {
  return consumeRateLimits(
    db,
    [
      { key: `barcode:m:${userId}`, rule: BARCODE_RATE_RULES.minute },
      { key: `barcode:d:${userId}`, rule: BARCODE_RATE_RULES.day },
    ],
    now,
  );
}
