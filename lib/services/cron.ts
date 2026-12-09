/**
 * Günlük iş (SPEC §7.3): hava tahmini önbelleğini tazele → her hane için hedefleri güncelle → kuralları değerlendir
 * → e-postaları ve anlık bildirimleri dağıt; ardından günde bir kez temizlik. Vercel Cron günde üç kez çağırır
 * (vercel.json).
 *
 * - Hava tahmini (Open-Meteo): her farklı yaklaşık koordinat için günde bir istek; en fazla `WEATHER_BUDGET_MS`
 *   sürer, çekilemeyenler sonraki çalıştırmada denenir. Hata değerlendirmeyi durdurmaz (hava kuralları atlanır).
 *
 * - Değerlendirme günde bir kez: hanenin yerel bugünü `last_evaluated_on` ise atlanır (pano da aynı işi yapar).
 *   Böylece 07:00 ve 15:00 çalıştırmaları yalnızca dağıtır.
 * - Haneler sınırlı eşzamanlılıkla (3) işlenir; süre bütçesi (~240 sn) dolunca yeni haneye başlanmaz. En uzun
 *   süredir dağıtılmamış haneler önce gelir: yarım kalan çalıştırma hep aynı haneleri aç bırakmaz.
 * - Dağıtım `(hane, dilim)` kilidiyle tekildir (lib/services/notify.ts).
 * - Günlüğe kişisel veri yazılmaz: yalnızca sayılar, süreler ve hane kimlikleri.
 */
import { asc, sql } from "drizzle-orm";
import { createElement } from "react";
import { todayInTz } from "@/lib/dates";
import type { Db } from "@/lib/db/client";
import { type CatalogItem, cronState, dispatchClaim, household } from "@/lib/db/schema";
import { sendEmail } from "@/lib/email/send";
import { CronAlertEmail } from "@/lib/email/templates/cron-alert";
import { env } from "@/lib/env";
import { safeErrorMessage } from "@/lib/observability";
import { evaluateHousehold } from "./alerts";
import { loadGlobalCatalog } from "./model";
import { dispatchHousehold, dispatchSlot } from "./notify";
import { purgeExpired, type PurgeResult } from "./purge";
import { refreshWeatherCache, type WeatherRefreshOptions, type WeatherRefreshResult } from "./weather";

export const CRON_CONCURRENCY = 3;
/** Rotanın üst sınırı (app/api/cron/daily: maxDuration = 300). */
export const CRON_MAX_DURATION_MS = 300_000;
/** Bu süreden sonra yeni haneye başlanmaz. */
export const CRON_BUDGET_MS = 240_000;
/** Temizlik en fazla bu sıklıkla (günde bir). */
const PURGE_EVERY_MS = 20 * 3_600_000;
/** Temizliğe başlamak için kalması gereken en az süre. */
const PURGE_MIN_REMAINING_MS = 30_000;
/** Hava tahmini tazeleme için en fazla süre (değerlendirmeden önce). */
export const WEATHER_BUDGET_MS = 30_000;
/** Yönetici uyarısı en fazla bu sıklıkla. */
export const ADMIN_ALERT_EVERY_MS = 6 * 3_600_000;

export interface DailyRunError {
  householdId: string;
  phase: "evaluate" | "dispatch";
  error: string;
}

export interface DailyRunSummary {
  slot: string;
  households: number;
  /** Bu çalıştırmada değerlendirilen */
  evaluated: number;
  /** Bugün zaten değerlendirilmiş (atlanan) */
  skipped: number;
  /** Süre bütçesi dolduğu için başlanmayan */
  deferred: number;
  /** Bu çalıştırmanın dağıttığı */
  dispatched: number;
  /** Bu dilimde başka bir çalıştırmanın dağıttığı */
  alreadyDispatched: number;
  created: number;
  resolved: number;
  instantEmails: number;
  digestEmails: number;
  emails: number;
  failedEmails: number;
  /** Anlık bildirim (Web Push) alan üye sayısı */
  pushes: number;
  failedPushes: number;
  /** Hava tahmini tazeleme (null: atlandı ya da başarısız) */
  weather: WeatherRefreshResult | null;
  errors: DailyRunError[];
  purge: PurgeResult | null;
  adminAlert: "sent" | "throttled" | "failed" | null;
  /** Aşama süreleri (ms). eval ve dispatch, eşzamanlı işlenen hanelerin sürelerinin toplamıdır. */
  ms: { load: number; weather: number; eval: number; dispatch: number; purge: number; total: number };
}

export interface RunDailyOptions {
  concurrency?: number;
  budgetMs?: number;
  /** Dağıtım dilimi (varsayılan: dispatchSlot(now)) */
  slot?: string;
  /** Temizlik yapılsın mı (varsayılan: evet, günde bir) */
  purge?: boolean;
  /** Hava tahmini tazeleme (false: atla; nesne: testler için fetch vb.) */
  weather?: false | WeatherRefreshOptions;
}

/** Günlüğe ve yanıta yazılan hata metni: kısaltılmış; sorgu parametreleri ve e-posta adresleri atılır. */
const safeError = (err: unknown) => safeErrorMessage(err, 200);

/**
 * Atomik seyreltme işareti: son işaret `everyMs`'ten eskiyse (ya da hiç yoksa) şimdiye çeker ve true döndürür.
 * Eşzamanlı iki çalıştırmadan yalnızca biri true alır.
 */
export async function takeCronMarker(db: Db, key: string, now: Date, everyMs: number): Promise<boolean> {
  const res = (await db.execute(sql`
    insert into ${cronState} ("key", "at") values (${key}, ${now.toISOString()}::timestamptz)
    on conflict ("key") do update set "at" = excluded."at"
    where ${cronState.at} <= ${new Date(now.getTime() - everyMs).toISOString()}::timestamptz
    returning "key"`)) as unknown as { rows: unknown[] };
  return res.rows.length > 0;
}

/** Hane sırası: en uzun süredir dağıtılmamış → en uzun süredir değerlendirilmemiş → en eski. */
export async function householdsInRunOrder(db: Db) {
  const lastDispatch = sql`(select max(${dispatchClaim.claimedAt}) from ${dispatchClaim} where ${dispatchClaim.householdId} = ${household.id})`;
  return db
    .select({ id: household.id, timezone: household.timezone, lastEvaluatedOn: household.lastEvaluatedOn })
    .from(household)
    .orderBy(sql`${lastDispatch} asc nulls first`, sql`${household.lastEvaluatedOn} asc nulls first`, asc(household.createdAt));
}

export async function runDaily(db: Db, now = new Date(), opts: RunDailyOptions = {}): Promise<DailyRunSummary> {
  const t0 = performance.now();
  const budgetMs = opts.budgetMs ?? CRON_BUDGET_MS;
  const deadline = t0 + budgetMs;
  const slot = opts.slot ?? dispatchSlot(now);
  const summary: DailyRunSummary = {
    slot,
    households: 0,
    evaluated: 0,
    skipped: 0,
    deferred: 0,
    dispatched: 0,
    alreadyDispatched: 0,
    created: 0,
    resolved: 0,
    instantEmails: 0,
    digestEmails: 0,
    emails: 0,
    failedEmails: 0,
    pushes: 0,
    failedPushes: 0,
    weather: null,
    errors: [],
    purge: null,
    adminAlert: null,
    ms: { load: 0, weather: 0, eval: 0, dispatch: 0, purge: 0, total: 0 },
  };

  // Hava tahmini: değerlendirmeden önce, süre sınırlı. Hata tüm işi durdurmaz.
  if (opts.weather !== false) {
    const t = performance.now();
    try {
      summary.weather = await refreshWeatherCache(db, now, {
        ...(opts.weather ?? {}),
        deadline: Math.min(t + WEATHER_BUDGET_MS, deadline),
      });
    } catch (err) {
      console.error(`[cron] hava tahmini tazelenemedi: ${safeError(err)}`);
    }
    summary.ms.weather = Math.round(performance.now() - t);
  }

  const tLoad = performance.now();
  const hhs = await householdsInRunOrder(db);
  summary.households = hhs.length;
  summary.ms.load = Math.round(performance.now() - tLoad);

  // Genel katalog: yalnızca değerlendirme ya da özet gerekirse, çalıştırma başına bir kez.
  let catalogPromise: Promise<CatalogItem[]> | null = null;
  const globalCatalog = () =>
    (catalogPromise ??= loadGlobalCatalog(db).catch((err: unknown) => {
      catalogPromise = null; // geçici hata tüm haneleri düşürmesin: sonraki hane yeniden dener
      throw err;
    }));
  let evalMs = 0;
  let dispatchMs = 0;

  async function processHousehold(hh: (typeof hhs)[number]) {
    let today: string | null = null;
    try {
      today = todayInTz(hh.timezone, now);
    } catch {
      // Geçersiz saat dilimi: değerlendirme kendi hatasını kaydeder.
    }
    if (today !== null && hh.lastEvaluatedOn === today) {
      summary.skipped++;
    } else {
      const t = performance.now();
      try {
        const ev = await evaluateHousehold(db, hh.id, { now, today: today ?? undefined, globalCatalog: await globalCatalog() });
        summary.evaluated++;
        summary.created += ev.created + ev.reopened;
        summary.resolved += ev.resolved;
      } catch (err) {
        console.error(`[cron] hane ${hh.id} değerlendirilemedi: ${safeError(err)}`);
        summary.errors.push({ householdId: hh.id, phase: "evaluate", error: safeError(err) });
        return;
      } finally {
        evalMs += performance.now() - t;
      }
    }
    const t = performance.now();
    try {
      const d = await dispatchHousehold(db, hh.id, now, { slot, globalCatalog });
      if (d.skipped) {
        summary.alreadyDispatched++;
      } else {
        summary.dispatched++;
        summary.instantEmails += d.instantEmails;
        summary.digestEmails += d.digestEmails;
        summary.failedEmails += d.failedEmails;
        summary.pushes += d.pushes;
        summary.failedPushes += d.failedPushes;
      }
    } catch (err) {
      console.error(`[cron] hane ${hh.id} dağıtılamadı: ${safeError(err)}`);
      summary.errors.push({ householdId: hh.id, phase: "dispatch", error: safeError(err) });
    } finally {
      dispatchMs += performance.now() - t;
    }
  }

  // Sınırlı eşzamanlılık: her işçi sıradaki haneyi alır; bütçe dolunca yeni haneye başlanmaz (her çalıştırma en
  // az bir haneyle ilerler: yükleme uzun sürse bile sıranın başındaki hane aç kalmaz).
  let next = 0;
  let started = 0;
  const worker = async () => {
    while (next < hhs.length && (started === 0 || performance.now() < deadline)) {
      const hh = hhs[next++];
      started++;
      await processHousehold(hh);
    }
  };
  const workers = Math.max(1, Math.min(opts.concurrency ?? CRON_CONCURRENCY, hhs.length));
  await Promise.all(Array.from({ length: workers }, worker));
  summary.deferred = hhs.length - started;
  summary.emails = summary.instantEmails + summary.digestEmails;
  summary.ms.eval = Math.round(evalMs);
  summary.ms.dispatch = Math.round(dispatchMs);

  // Temizlik: günde bir, kalan süre yeterliyse (rotanın üst sınırından 20 sn önce durur).
  const hardStop = t0 + CRON_MAX_DURATION_MS - 20_000;
  if (opts.purge !== false && hardStop - performance.now() > PURGE_MIN_REMAINING_MS) {
    const t = performance.now();
    try {
      if (await takeCronMarker(db, "purge", now, PURGE_EVERY_MS)) {
        summary.purge = await purgeExpired(db, now, { deadline: hardStop });
      }
    } catch (err) {
      console.error(`[cron] temizlik başarısız: ${safeError(err)}`);
    }
    summary.ms.purge = Math.round(performance.now() - t);
  }

  if (summary.errors.length || summary.deferred || summary.failedEmails) {
    summary.adminAlert = await sendAdminAlert(db, summary, now);
  }

  summary.ms.total = Math.round(performance.now() - t0);
  console.log(formatCronLog(summary));
  return summary;
}

/** Tek satırlık özet: `[cron] slot=… households=… evaluated=… … ms: load=… eval=… dispatch=… total=…` */
export function formatCronLog(s: DailyRunSummary): string {
  const purged = s.purge ? Object.values(s.purge.deleted).reduce((a, b) => a + b, 0) : null;
  return (
    `[cron] slot=${s.slot} households=${s.households} evaluated=${s.evaluated} skipped=${s.skipped} deferred=${s.deferred} ` +
    `dispatched=${s.dispatched} alreadyDispatched=${s.alreadyDispatched} emails=${s.emails} failedEmails=${s.failedEmails} ` +
    `pushes=${s.pushes} failedPushes=${s.failedPushes}` +
    (s.weather ? ` weather=${s.weather.fetched}/${s.weather.coords - s.weather.cached} weatherFailed=${s.weather.failed} weatherMs=${s.ms.weather}` : "") +
    ` errors=${s.errors.length}${purged !== null ? ` purged=${purged}` : ""} ` +
    `ms: load=${s.ms.load} eval=${s.ms.eval} dispatch=${s.ms.dispatch} purge=${s.ms.purge} total=${s.ms.total}`
  );
}

/** ADMIN_EMAIL tanımlıysa kısa uyarı (en fazla 6 saatte bir). Yalnızca sayılar ve hane kimlikleri. */
async function sendAdminAlert(db: Db, s: DailyRunSummary, now: Date): Promise<DailyRunSummary["adminAlert"]> {
  const to = env.adminEmail;
  if (!to) return null;
  try {
    if (!(await takeCronMarker(db, "admin_alert", now, ADMIN_ALERT_EVERY_MS))) return "throttled";
    const lines = [
      `Hane: ${s.households} · değerlendirilen: ${s.evaluated} · dağıtılan: ${s.dispatched}`,
      `Hata: ${s.errors.length} · süre nedeniyle ertelenen: ${s.deferred} · gönderilemeyen e-posta: ${s.failedEmails}`,
      ...[...new Set(s.errors.map((e) => e.phase))].map((p) => `${p === "evaluate" ? "Değerlendirme" : "Dağıtım"} hatası: ${s.errors.filter((e) => e.phase === p).length}`),
    ];
    const ids = [...new Set(s.errors.map((e) => e.householdId))].slice(0, 50);
    const res = await sendEmail({
      db,
      to,
      subject: `[Kiler] Günlük iş: ${s.errors.length} hata, ${s.deferred} ertelenen`,
      kind: "cron_alert",
      react: createElement(CronAlertEmail, { slot: s.slot, lines, householdIds: ids }),
    });
    return res.ok ? "sent" : "failed";
  } catch (err) {
    console.error(`[cron] yönetici uyarısı gönderilemedi: ${safeError(err)}`);
    return "failed";
  }
}
