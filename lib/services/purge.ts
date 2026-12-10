/**
 * Günlük temizlik: süresi geçmiş/eskimiş kayıtları küçük partiler hâlinde siler. İdempotenttir; yarıda kalırsa
 * bir sonraki çalıştırma kaldığı yerden devam eder. Her parti ayrı bir ifadedir (uzun kilit/işlem yok).
 *
 * Yeni bir tablo eklemek için `purgeTargets` listesine bir giriş ekleyin (bkz. GENİŞLETME NOKTASI).
 */
import { and, eq, gte, inArray, lt, type SQL, sql } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import type { Db } from "@/lib/db/client";
import {
  aiUsage,
  alert,
  appRateLimit,
  barcodeCache,
  dispatchClaim,
  emailActionToken,
  emailLog,
  pushSubscription,
  rateLimit,
  session,
  signupCode,
  verification,
  weatherCache,
} from "@/lib/db/schema";

const DAY_MS = 86_400_000;

export const RETENTION = {
  /** Süresi dolduktan sonra e-posta düğmesi belirteçleri (kullanıcıya "süresi doldu" diyebilmek için kısa süre tutulur) */
  emailActionTokenAfterExpiryDays: 7,
  emailLogDays: 180,
  /** Çözülmüş / onaylanmış uyarılar (gönderim kayıtları ve düğmeleri FK ile birlikte silinir) */
  closedAlertDays: 180,
  /** Open Food Facts'te bulunamayan barkodlar yeniden sorulabilsin */
  negativeBarcodeDays: 30,
  dispatchClaimDays: 30,
  /** İstek sınırı pencereleri en çok 1 gündür; 2 günden eski sayaçlar artık hiçbir pencereyi etkilemez */
  rateLimitDays: 2,
  /** Hava tahmini önbelleği (Open-Meteo) */
  weatherCacheDays: 14,
  /** Sürekli başarısız olan (ör. tarayıcı verisi silinmiş) anlık bildirim abonelikleri */
  stalePushFailures: 10,
  stalePushDays: 30,
  /** Kayıt davet kodları: kullanıldıktan, iptal edildikten ya da süresi dolduktan sonra (ayrıldığı adresle birlikte) */
  signupCodeDays: 30,
  /** Yapay zekâ kullanım kayıtları (günlük sınır en çok 1 gün geriye bakar; geri kalanı maliyet takibi için) */
  aiUsageDays: 90,
} as const;

export interface PurgeTarget {
  /** Sonuçtaki anahtar */
  name: string;
  table: PgTable;
  /** Silinecek satırlar */
  where: SQL;
}

/** Temizlenecek tablolar ve koşulları. */
export function purgeTargets(now: Date): PurgeTarget[] {
  const ago = (days: number) => new Date(now.getTime() - days * DAY_MS);
  return [
    { name: "emailActionTokens", table: emailActionToken, where: lt(emailActionToken.expiresAt, ago(RETENTION.emailActionTokenAfterExpiryDays)) },
    { name: "verifications", table: verification, where: lt(verification.expiresAt, now) },
    { name: "sessions", table: session, where: lt(session.expiresAt, now) },
    { name: "emailLogs", table: emailLog, where: lt(emailLog.createdAt, ago(RETENTION.emailLogDays)) },
    {
      name: "alerts",
      table: alert,
      // Onaylanmış ama koşulu süren uyarının last_seen_at'i her değerlendirmede güncellenir: yalnızca gerçekten
      // eskimiş olanlar silinir (aksi halde yeniden açılıp yeniden gönderilirdi). alert_delivery ve
      // email_action_token satırları ON DELETE CASCADE ile birlikte silinir.
      where: and(
        inArray(alert.state, ["resolved", "acknowledged"]),
        sql`coalesce(${alert.resolvedAt}, ${alert.lastSeenAt}) < ${ago(RETENTION.closedAlertDays).toISOString()}::timestamptz`,
      )!,
    },
    {
      name: "negativeBarcodes",
      table: barcodeCache,
      where: and(eq(barcodeCache.found, false), lt(barcodeCache.fetchedAt, ago(RETENTION.negativeBarcodeDays)))!,
    },
    { name: "dispatchClaims", table: dispatchClaim, where: lt(dispatchClaim.claimedAt, ago(RETENTION.dispatchClaimDays)) },
    // Better Auth IP sayaçları (last_request: epoch ms) ve uygulama sayaçları (barkod vb.)
    { name: "rateLimits", table: rateLimit, where: lt(rateLimit.lastRequest, ago(RETENTION.rateLimitDays).getTime()) },
    { name: "appRateLimits", table: appRateLimit, where: lt(appRateLimit.windowStart, ago(RETENTION.rateLimitDays)) },
    {
      name: "weatherCache",
      table: weatherCache,
      where: lt(weatherCache.fetchedOn, ago(RETENTION.weatherCacheDays).toISOString().slice(0, 10)),
    },
    {
      name: "stalePushSubscriptions",
      table: pushSubscription,
      where: and(
        gte(pushSubscription.failureCount, RETENTION.stalePushFailures),
        sql`coalesce(${pushSubscription.lastSuccessAt}, ${pushSubscription.createdAt}) < ${ago(RETENTION.stalePushDays).toISOString()}::timestamptz`,
      )!,
    },
    {
      name: "signupCodes",
      table: signupCode,
      where: sql`coalesce(${signupCode.usedAt}, ${signupCode.revokedAt}, ${signupCode.expiresAt}) < ${ago(RETENTION.signupCodeDays).toISOString()}::timestamptz`,
    },
    { name: "aiUsage", table: aiUsage, where: lt(aiUsage.createdAt, ago(RETENTION.aiUsageDays)) },
    // GENİŞLETME NOKTASI: yeni bir geçici tablo eklendiğinde buraya ekleyin.
  ];
}

export interface PurgeOptions {
  /** Parti büyüklüğü (satır) */
  batchSize?: number;
  /** Tablo başına en fazla parti (bir çalıştırmada); kalanlar sonraki güne */
  maxBatchesPerTable?: number;
  /** Bu andan (performance.now() ms) sonra yeni parti başlatılmaz */
  deadline?: number;
}

export interface PurgeResult {
  deleted: Record<string, number>;
  /** Tüm tablolar bitti mi (false: parti sınırı ya da süre doldu; sonraki çalıştırma devam eder) */
  complete: boolean;
  ms: number;
}

/** Tek parti: koşula uyan en fazla `limit` satırı siler, silinen satır sayısını döndürür. */
async function deleteBatch(db: Db, t: PurgeTarget, limit: number): Promise<number> {
  const rows = await db
    .delete(t.table)
    .where(sql`ctid = any(array(select ctid from ${t.table} where ${t.where} limit ${limit}))`)
    .returning({ one: sql<number>`1` });
  return rows.length;
}

export async function purgeExpired(db: Db, now = new Date(), opts: PurgeOptions = {}): Promise<PurgeResult> {
  const started = performance.now();
  const batchSize = opts.batchSize ?? 500;
  const maxBatches = opts.maxBatchesPerTable ?? 20;
  const deleted: Record<string, number> = {};
  let complete = true;

  for (const t of purgeTargets(now)) {
    deleted[t.name] = 0;
    for (let i = 0; ; i++) {
      if (i >= maxBatches || (opts.deadline !== undefined && performance.now() > opts.deadline)) {
        complete = false;
        break;
      }
      const n = await deleteBatch(db, t, batchSize);
      deleted[t.name] += n;
      if (n < batchSize) break;
    }
  }
  return { deleted, complete, ms: Math.round(performance.now() - started) };
}
