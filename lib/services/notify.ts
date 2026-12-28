/**
 * E-posta dağıtıcısı (SPEC §7.3–7.4): açık uyarıları üye bazında anlık e-postaya ya da haftalık özete koyar.
 *
 * - Bildirim ayarları kişiseldir (membership.notify); kim neyi aldı `alert_delivery` tablosunda.
 * - Aynı çalıştırmadaki tüm anlık uyarılar üye başına tek e-postada toplanır.
 * - E-postadaki düğmeler imzalı (rastgele belirteç, veritabanında yalnızca HMAC özeti), tek kullanımlık, 7 gün
 *   geçerli; abonelikten çıkma bağlantısı 180 gün geçerli ve tekrar kullanılabilir (RFC 8058 tek tıkla çıkış).
 *
 * Web Push (anlık bildirim): anlık kanal uyarıları, üyenin `push` ayarı açıksa ve abone cihazı varsa e-postaya ek
 * olarak bildirim olarak da gönderilir. Aynı kurallar (durum, notBefore, sessiz saatler, günlük sınır) uygulanır;
 * kim neyi aldı `alert_delivery` (kanal `push`) tablosunda ayrı izlenir. E-postadan çıkmış ya da adresi engellenmiş
 * üye de bildirimi alabilir (ayrı kanal). Push anahtarları yoksa bu adım atlanır.
 *
 * Tekrar gönderim koruması:
 * - Dilim kilidi: `(hane, dilim)` için `dispatch_claim` kaydını ekleyebilen tek çalıştırma dağıtır
 *   (`insert … on conflict do nothing returning`). Üst üste binen çalıştırmalar aynı e-postayı iki kez göndermez.
 * - En fazla bir kez: gönderim kaydı (`alert_delivery`, özet için `last_digest_at`) e-postadan ÖNCE yazılır.
 *   Gönderim başarısız olursa kayıt geri alınır; gönderimle kayıt arasında süreç çökerse e-posta yeniden
 *   gönderilmez (kayıt zaten var). Böylece çökme sınırsız tekrar gönderime yol açamaz.
 */
import { createHmac, randomBytes } from "node:crypto";
import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { type InstantDecision, instantDecision, isDigestDue, type StockPayload } from "@/lib/alerts";
import { badgeCount } from "@/lib/alerts/badge";
import { TASK_UNIT } from "@/lib/catalog/buyable";
import { addDays, formatDateTr, isoDate, todayInTz } from "@/lib/dates";
import type { Db } from "@/lib/db/client";
import {
  type AlertRow,
  alert,
  alertDelivery,
  type CatalogItem,
  dispatchClaim,
  emailActionToken,
  emailSuppression,
  household,
  membership,
  scoreSnapshot,
  user,
} from "@/lib/db/schema";
import { sendEmail } from "@/lib/email/send";
import { digestSubject, digestUse, remainingTile } from "@/lib/email/digest";
import { DigestEmail, type DigestAutonomy, type DigestSection, type EmailAlertItem, type EmailLine, InstantAlertEmail } from "@/lib/email/templates/alerts";
import { tidyTitle } from "@/lib/inventory/title";
import { buildUsePlan } from "@/lib/inventory/use-plan";
import { autonomyDigest, getAutonomy } from "@/lib/services/autonomy";
import { emailActionKey, env } from "@/lib/env";
import { formatNumber } from "@/lib/i18n/tr";
import { resolveNotify } from "@/lib/notify";
import { type PushConfig, pushConfig } from "@/lib/push/send";
import { listLots } from "./inventory";
import { loadHouseholdModel, primaryPlan } from "./model";
import { alertPushMessage, deliverPush, subscriptionsForHousehold } from "./push";
import { loadUseRates, planSettingsOf } from "./use-rates";

const DAY_MS = 86_400_000;
/** Tek kullanımlık düğmeler (tüketildi, ertele, listeye ekle) */
export const TOKEN_TTL_MS = 7 * DAY_MS;
/** Abonelikten çıkma bağlantısı (List-Unsubscribe): posta istemcileri eski e-postalardan da kullanabilsin */
export const UNSUBSCRIBE_TTL_MS = 180 * DAY_MS;
export type EmailActionKind = "consume" | "snooze7" | "add_to_list" | "unsubscribe";

/**
 * Belirteç özeti: EMAIL_ACTION_SECRET (yoksa BETTER_AUTH_SECRET) ile HMAC-SHA256 imzası. Veritabanında yalnızca bu
 * özet tutulur; anahtar değişirse gönderilmiş düğmeler geçersiz olur. Üretimde anahtar yoksa hata (bkz. emailActionKey).
 */
export function hashToken(token: string) {
  return createHmac("sha256", emailActionKey()).update(token).digest("hex");
}

export interface ActionTokenInput {
  householdId: string;
  userId: string;
  alertId: string | null;
  action: EmailActionKind;
  subjectId?: string | null;
}

type ActionTokenRow = typeof emailActionToken.$inferInsert;

/** Belirteç üretir (veritabanına yazmaz): satır + bağlantı. Dağıtıcı satırları tek seferde ekler. */
export function newActionToken(t: ActionTokenInput, now = new Date()): { row: ActionTokenRow; url: string } {
  const token = randomBytes(24).toString("base64url");
  const ttl = t.action === "unsubscribe" ? UNSUBSCRIBE_TTL_MS : TOKEN_TTL_MS;
  return {
    row: {
      tokenHash: hashToken(token),
      householdId: t.householdId,
      userId: t.userId,
      alertId: t.alertId,
      action: t.action,
      subjectId: t.subjectId ?? null,
      expiresAt: new Date(now.getTime() + ttl),
    },
    url: `${env.appUrl}/api/email-action/${token}`,
  };
}

export async function createActionToken(db: Db, t: ActionTokenInput, now = new Date()) {
  const { row, url } = newActionToken(t, now);
  await db.insert(emailActionToken).values(row);
  return url;
}

/** RFC 2369 + RFC 8058: posta istemcisinin "abonelikten çık" düğmesi, onay sayfası olmadan POST ile çalışır. */
export function unsubscribeHeaders(unsubscribeUrl: string): Record<string, string> {
  return {
    "List-Unsubscribe": `<${unsubscribeUrl}>`,
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  };
}

/* ------------------------------------------------------------------ */
/* Dilim                                                               */
/* ------------------------------------------------------------------ */

/** vercel.json'daki çalıştırma saatleri (UTC). Zamanlamayı değiştirirseniz burayı da güncelleyin. */
export const DISPATCH_WINDOWS_UTC = [5, 7, 15] as const;

/**
 * Çalıştırma dilimi: `now`'dan önceki (ya da ona eşit) en son çalıştırma saati, "YYYY-MM-DD@HH" (UTC).
 * Gecikmeli tetiklemeler (GitHub Actions dakikalarca gecikebilir) aynı dilime düşer; 05:00'ten önce önceki günün
 * son dilimi.
 */
export function dispatchSlot(now: Date): string {
  const windows = [...DISPATCH_WINDOWS_UTC].sort((a, b) => a - b);
  const h = now.getUTCHours();
  const current = [...windows].reverse().find((w) => w <= h);
  const day = current === undefined ? new Date(now.getTime() - DAY_MS) : now;
  const hour = current ?? windows[windows.length - 1];
  return `${isoDate(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate())}@${String(hour).padStart(2, "0")}`;
}

/** Dilim kilidi: kaydı ekleyebilen çalıştırma kazanır. Hane silinmişse kayıt eklenmez (false). */
export async function claimDispatch(db: Db, householdId: string, slot: string, now: Date): Promise<boolean> {
  const res = (await db.execute(sql`
    insert into ${dispatchClaim} ("household_id", "slot", "claimed_at")
    select ${household.id}, ${slot}, ${now.toISOString()}::timestamptz from ${household} where ${household.id} = ${householdId}
    on conflict do nothing
    returning "household_id"`)) as unknown as { rows: unknown[] };
  return res.rows.length > 0;
}

async function releaseDispatch(db: Db, householdId: string, slot: string) {
  await db.delete(dispatchClaim).where(and(eq(dispatchClaim.householdId, householdId), eq(dispatchClaim.slot, slot)));
}

/* ------------------------------------------------------------------ */
/* Dağıtım                                                             */
/* ------------------------------------------------------------------ */

function alertMessage(a: AlertRow): string | null {
  return typeof a.payload?.message === "string" ? a.payload.message : null;
}

/** Eksik kalem satırı: "Kâğıt mendil … 0 / 6 kutu". Yapılacak işte miktar anlamsızdır. */
function stockLine(a: AlertRow, showPlan: boolean): EmailLine {
  const p = (a.payload ?? {}) as Partial<StockPayload>;
  if (!p.name || p.target === undefined) return { label: a.title, value: "" };
  // Mesajın plan adından sonrası, stokta olup sayılmayan miktarın açıklamasıdır (ör. valf tipi)
  const extra = alertMessage(a)?.split(`(${p.planName}).`)[1]?.trim();
  return {
    label: p.name,
    value: p.unit === TASK_UNIT ? "Yapılacak" : `${formatNumber(p.current ?? 0, 2)} / ${formatNumber(p.target, 2)} ${p.unit ?? ""}`.trim(),
    note: [showPlan ? p.planName : null, extra].filter(Boolean).join(" · ") || null,
  };
}

function alertActions(a: AlertRow, userId: string, now: Date, tokens: ActionTokenRow[]) {
  const base = { householdId: a.householdId, userId, alertId: a.id };
  const link = (t: Omit<ActionTokenInput, "householdId" | "userId" | "alertId">) => {
    const { row, url } = newActionToken({ ...base, ...t }, now);
    tokens.push(row);
    return url;
  };
  const out: { label: string; href: string }[] = [];
  if (a.subjectType === "lot" && (a.rule.startsWith("EXPIR") || a.rule === "NO_DATE")) {
    if (a.rule !== "NO_DATE") out.push({ label: "Tüketildi", href: link({ action: "consume", subjectId: a.subjectId }) });
    out.push({ label: "Yenisini listeye ekle", href: link({ action: "add_to_list", subjectId: a.subjectId }) });
  } else if (a.subjectType === "target") {
    out.push({ label: "Listeye ekle", href: link({ action: "add_to_list", subjectId: a.subjectId }) });
  }
  out.push({ label: "7 gün ertele", href: link({ action: "snooze7" }) });
  return out;
}

export interface DispatchResult {
  /** Bu dilimde başka bir çalıştırma dağıttı (ya da hane yok): hiçbir şey yapılmadı */
  skipped: boolean;
  instantEmails: number;
  digestEmails: number;
  alertsSent: number;
  /** Gönderilemeyen e-postalar (sonraki dilimde yeniden denenir; özet hariç) */
  failedEmails: number;
  /** En az bir cihaza ulaşan anlık bildirim (üye başına bir) */
  pushes: number;
  /** Hiçbir cihaza ulaşamayan anlık bildirim (sonraki dilimde yeniden denenir) */
  failedPushes: number;
}

export interface DispatchOptions {
  /** Dilim (varsayılan: dispatchSlot(now)) */
  slot?: string;
  /** Günlük işin bir kez okuduğu genel katalog (yalnızca haftalık özet gerekirse çağrılır) */
  globalCatalog?: () => Promise<CatalogItem[]>;
  /** Web Push yapılandırması (varsayılan: ortamdan; null: push kapalı). Testler için. */
  pushConfig?: PushConfig | null;
  /** Push isteği için fetch (testler için) */
  fetchImpl?: typeof fetch;
}

const OPEN_STATES = ["open", "notified", "snoozed"] as const;

export async function dispatchHousehold(db: Db, householdId: string, now = new Date(), opts: DispatchOptions = {}): Promise<DispatchResult> {
  const result: DispatchResult = { skipped: false, instantEmails: 0, digestEmails: 0, alertsSent: 0, failedEmails: 0, pushes: 0, failedPushes: 0 };
  const slot = opts.slot ?? dispatchSlot(now);
  if (!(await claimDispatch(db, householdId, slot, now))) return { ...result, skipped: true };

  // En az bir gönderim kaydı yazıldıysa kilit bırakılmaz (aynı dilimde yeniden deneme yapılmaz).
  let recorded = false;
  try {
    // Günlük sınır için: son 36 saatte gönderilen anlık e-postaların kuralları.
    const dayStart = new Date(now.getTime() - 36 * 3_600_000);
    const [[hh], members, alertRows, deliveries, recent] = await Promise.all([
      db.select().from(household).where(eq(household.id, householdId)),
      db
        .select({ m: membership, u: user, suppressed: emailSuppression.reason })
        .from(membership)
        .innerJoin(user, eq(user.id, membership.userId))
        .leftJoin(emailSuppression, eq(emailSuppression.email, sql`lower(${user.email})`))
        .where(eq(membership.householdId, householdId)),
      db
        .select()
        .from(alert)
        .where(and(eq(alert.householdId, householdId), inArray(alert.state, [...OPEN_STATES]))),
      db
        .select({ d: alertDelivery })
        .from(alertDelivery)
        .innerJoin(alert, eq(alert.id, alertDelivery.alertId))
        .where(and(eq(alert.householdId, householdId), inArray(alert.state, [...OPEN_STATES]))),
      db
        .select({ d: alertDelivery, rule: alert.rule })
        .from(alertDelivery)
        .innerJoin(alert, eq(alert.id, alertDelivery.alertId))
        .where(and(eq(alert.householdId, householdId), inArray(alertDelivery.channel, ["instant", "push"]), gte(alertDelivery.sentAt, dayStart))),
    ]);
    if (!hh) return result;
    const tz = hh.timezone;
    const alerts = alertRows.filter((a) => a.state !== "snoozed" || (a.snoozeUntil != null && a.snoozeUntil <= now));

    // Web Push: yalnızca anahtarlar tanımlıysa ve anlık uyarı varsa abonelikler okunur.
    const push = opts.pushConfig === undefined ? pushConfig() : opts.pushConfig;
    const subs =
      push && alerts.some((a) => a.channel === "instant")
        ? await subscriptionsForHousehold(db, householdId, members.map((x) => x.u.id))
        : [];

    const settingsUrl = `${env.appUrl}/ayarlar/bildirimler`;
    const notifiedIds = new Set<string>();

    // Bir üyedeki beklenmeyen hata diğer üyeleri durdurmaz; ilk hata sonunda yeniden fırlatılır.
    let memberError: unknown = null;
    for (const { m, u, suppressed } of members) {
      const settings = resolveNotify(m.notify);

      // --- Anlık bildirim (Web Push): e-postadan bağımsız kanal ---
      const mySubs = subs.filter((x) => x.userId === u.id);
      if (push && settings.push && mySubs.length) {
        try {
          const minePush = deliveries.filter((x) => x.d.userId === u.id && x.d.channel === "push").map((x) => x.d);
          // Push ayarı açık = bu kanal için "anlık" açık; e-posta aboneliği push'u etkilemez. Sessiz saatler ortak.
          const pushSettings = { ...settings, instant: true, unsubscribed: false };
          const toPush = alerts.filter((a) => {
            if (a.channel !== "instant") return false;
            const prev = minePush.find((d) => d.alertId === a.id);
            const lastSame = recent
              .filter((r) => r.d.userId === u.id && r.d.channel === "push" && r.rule === a.rule)
              .reduce<Date | null>((acc, r) => (!acc || r.d.sentAt > acc ? r.d.sentAt : acc), null);
            return (
              instantDecision(
                { rule: a.rule, channel: a.channel, state: a.state === "snoozed" ? "open" : a.state, sendAfter: a.sendAfter },
                pushSettings,
                now,
                tz,
                { delivered: !!prev && prev.sentAt >= a.firstSeenAt, lastInstantSameRuleAt: lastSame },
              ).action === "send"
            );
          });
          if (toPush.length) {
            const previous = new Map(minePush.map((d) => [d.alertId, d.sentAt]));
            // E-postadaki gibi önce kayıt, sonra gönderim (çökme yinelenen bildirime yol açmaz).
            await recordDeliveries(db, toPush, u.id, "push", now);
            recorded = true;
            const badge = badgeCount(alerts);
            const res = await deliverPush(db, mySubs, { ...alertPushMessage(toPush, hh.name, householdId), badge }, {
              config: push,
              urgency: toPush.some((a) => a.severity === "critical") ? "high" : "normal",
              topic: `uyari-${householdId.slice(0, 8)}`,
              fetchImpl: opts.fetchImpl,
              now,
            });
            if (res.sent > 0) {
              result.pushes++;
              for (const a of toPush) notifiedIds.add(a.id);
            } else if (res.failed > 0) {
              // Hiçbir cihaza ulaşılamadı (geçici hata): kayıt geri alınır, sonraki dilimde yeniden denenir.
              result.failedPushes++;
              await revertDeliveries(db, toPush, u.id, "push", previous);
            }
          }
        } catch (err) {
          memberError ??= err;
        }
      }

      // Abonelikten çıkmış ya da adresi engellenmiş (geri dönme/şikâyet) üyeye e-posta gönderilmez.
      if (settings.unsubscribed || suppressed) continue;
      try {
        const mine = deliveries.filter((x) => x.d.userId === u.id).map((x) => x.d);

        // --- Anlık ---
        const toSend: AlertRow[] = [];
        for (const a of alerts) {
          if (a.channel !== "instant") continue;
          const prev = mine.find((d) => d.alertId === a.id && d.channel === "instant");
          const delivered = !!prev && prev.sentAt >= a.firstSeenAt;
          const lastSame = recent
            .filter((r) => r.d.userId === u.id && r.d.channel === "instant" && r.rule === a.rule)
            .reduce<Date | null>((acc, r) => (!acc || r.d.sentAt > acc ? r.d.sentAt : acc), null);
          const decision: InstantDecision = instantDecision(
            { rule: a.rule, channel: a.channel, state: a.state === "snoozed" ? "open" : a.state, sendAfter: a.sendAfter },
            settings,
            now,
            tz,
            { delivered, lastInstantSameRuleAt: lastSame },
          );
          if (decision.action === "send") toSend.push(a);
        }
        if (toSend.length) {
          // Kritik eksikler tek blokta toplanır ("günde en fazla bir"); diğer uyarılar kendi düğmeleriyle.
          const critical = toSend.filter((a) => a.rule === "MISSING_CRITICAL");
          const others = toSend.filter((a) => a.rule !== "MISSING_CRITICAL").slice(0, 15);
          const tokens: ActionTokenRow[] = [];
          const items: EmailAlertItem[] = others.map((a) => {
            const daysLeft = a.payload?.daysLeft;
            return {
              title: tidyTitle(a.title),
              message: alertMessage(a),
              severity: a.severity,
              actions: alertActions(a, u.id, now, tokens),
              tile: typeof daysLeft === "number" ? remainingTile(daysLeft, daysLeft < 0 ? "expired" : "now") : undefined,
            };
          });
          if (critical.length) {
            const plans = new Set(critical.map((a) => a.payload?.planId));
            const lines = critical.slice(0, 12).map((a) => stockLine(a, plans.size > 1));
            if (critical.length > 12) lines.push({ label: `ve ${critical.length - 12} kalem daha`, value: "" });
            items.unshift({
              title: critical.length === 1 ? critical[0].title : `Kritik eksikler (${critical.length})`,
              message: critical.length === 1 ? alertMessage(critical[0]) : null,
              lines: critical.length === 1 ? undefined : lines,
              severity: "high",
              actions: [{ label: "Eksikleri gör ve listeye ekle", href: `${env.appUrl}/plan?goster=kritik` }],
            });
          }
          const sent = [...critical, ...others];
          const unsub = newActionToken({ householdId, userId: u.id, alertId: null, action: "unsubscribe" }, now);
          tokens.push(unsub.row);
          const subject = items.length === 1 ? `[Kiler] ${items[0].title}` : `[Kiler] ${items.length} uyarı: ${items[0].title}`;

          // Önce kayıt (belirteçler + gönderim), sonra e-posta.
          const previous = new Map(mine.filter((d) => d.channel === "instant").map((d) => [d.alertId, d.sentAt]));
          await db.transaction(async (tx) => {
            await tx.insert(emailActionToken).values(tokens);
            await recordDeliveries(tx, sent, u.id, "instant", now);
          });
          recorded = true;
          const res = await sendEmail({
            db,
            to: u.email,
            subject,
            kind: "alert",
            react: InstantAlertEmail({ householdName: hh.name, items, appUrl: `${env.appUrl}/pano`, settingsUrl, unsubscribeUrl: unsub.url }),
            headers: unsubscribeHeaders(unsub.url),
            idempotencyKey: `kiler/alert/${householdId}/${u.id}/${slot}`,
          });
          if (res.ok) {
            result.instantEmails++;
            result.alertsSent += sent.length;
            for (const a of sent) notifiedIds.add(a.id);
          } else if (!res.suppressed) {
            // Gönderilmedi: kaydı geri al; sonraki dilimde yeniden denenir.
            result.failedEmails++;
            await revertDeliveries(db, sent, u.id, "instant", previous);
            await db.delete(emailActionToken).where(inArray(emailActionToken.tokenHash, tokens.map((t) => t.tokenHash)));
          }
        }

        // --- Haftalık özet ---
        if (isDigestDue(now, settings, m.lastDigestAt, tz)) {
          // Gönderim zamanı gelmemiş uyarılar (ör. yeni hanenin ilk günlerindeki kritik eksikler) özete de girmez.
          const due = alerts.filter((a) => !a.sendAfter || a.sendAfter <= now);
          const digest = await buildDigest(db, hh, u, due, now, settingsUrl, opts.globalCatalog);
          // Özet dilimi e-postadan önce işaretlenir: gönderimden sonra çökme özeti yeniden göndermez.
          // (Önceki davranış korunur: gönderilemeyen özet bir sonraki haftaya kalır.)
          await db.transaction(async (tx) => {
            await tx
              .update(membership)
              .set({ lastDigestAt: now })
              .where(and(eq(membership.householdId, householdId), eq(membership.userId, u.id)));
            if (digest) await tx.insert(emailActionToken).values(digest.unsubscribe.row);
          });
          recorded = true;
          if (digest) {
            const res = await sendEmail({
              db,
              to: u.email,
              subject: digest.subject,
              kind: "digest",
              react: digest.react,
              headers: unsubscribeHeaders(digest.unsubscribe.url),
              idempotencyKey: `kiler/digest/${householdId}/${u.id}/${slot}`,
            });
            if (res.ok) {
              result.digestEmails++;
              await recordDeliveries(db, digest.included, u.id, "digest", now);
              for (const a of digest.included) notifiedIds.add(a.id);
            } else if (!res.suppressed) {
              result.failedEmails++;
            }
          }
        }
      } catch (err) {
        memberError ??= err;
      }
    }

    if (notifiedIds.size) {
      await db
        .update(alert)
        .set({ state: "notified", lastNotifiedAt: now })
        .where(and(inArray(alert.id, [...notifiedIds]), inArray(alert.state, ["open", "snoozed"])));
    }
    if (memberError) throw memberError;
    await db
      .update(dispatchClaim)
      .set({ finishedAt: new Date() })
      .where(and(eq(dispatchClaim.householdId, householdId), eq(dispatchClaim.slot, slot)));
    return result;
  } catch (err) {
    // Hiçbir şey kaydedilmediyse kilidi bırak: aynı dilimde yeniden deneme (ör. GitHub Actions) çalışabilsin.
    if (!recorded) await releaseDispatch(db, householdId, slot).catch(() => {});
    throw err;
  }
}

type DeliveryChannel = "instant" | "digest" | "push";

async function recordDeliveries(db: Db, alerts: AlertRow[], userId: string, channel: DeliveryChannel, now: Date) {
  if (!alerts.length) return;
  await db
    .insert(alertDelivery)
    .values(alerts.map((a) => ({ alertId: a.id, userId, channel, sentAt: now })))
    .onConflictDoUpdate({ target: [alertDelivery.alertId, alertDelivery.userId, alertDelivery.channel], set: { sentAt: now } });
}

/** Başarısız gönderimden sonra: yeni kayıtlar silinir, önceden var olanların zamanı geri yüklenir. */
async function revertDeliveries(db: Db, alerts: AlertRow[], userId: string, channel: DeliveryChannel, previous: Map<string, Date>) {
  if (!alerts.length) return;
  const ids = alerts.map((a) => a.id);
  const restore = ids.filter((id) => previous.has(id)).map((id) => ({ alertId: id, userId, channel, sentAt: previous.get(id)! }));
  await db.transaction(async (tx) => {
    await tx
      .delete(alertDelivery)
      .where(and(inArray(alertDelivery.alertId, ids), eq(alertDelivery.userId, userId), eq(alertDelivery.channel, channel)));
    if (restore.length) await tx.insert(alertDelivery).values(restore);
  });
}

/** Tüketim listesi dışındaki bölümler. `stock`: ad ve miktar satırı; diğerleri başlık ve açıklama. */
const SECTION_RULES: { title: string; rules: string[]; max: number; stock?: boolean; urgent?: boolean }[] = [
  { title: "Deprem", rules: ["QUAKE_NEARBY"], max: 8, urgent: true },
  { title: "Kritik eksikler", rules: ["MISSING_CRITICAL"], max: 8, stock: true },
  { title: "Acil çanta", rules: ["BAG_PACK"], max: 8 },
  { title: "Zamanı gelen kontroller", rules: ["CHECK_DUE"], max: 8 },
  { title: "Mevsim ve hava durumu", rules: ["SEASON_WINTER", "SEASON_SUMMER", "LOCATION_RISK", "FROST_FORECAST", "HEAT_FORECAST", "STORM_FORECAST"], max: 8 },
  { title: "Hedefin altında", rules: ["BELOW_TARGET"], max: 5, stock: true },
  { title: "Diğer", rules: ["CHILD_REACH", "AGE_MILESTONE", "ORDER_DUE", "NO_DATE"], max: 5 },
];
const USE_RULES = ["USE_SOON", "EXPIRY_SOON", "EXPIRED_STT", "EXPIRED_SKT", "EXPIRED_TETT"];

/** Haftalık özet içeriği; gösterilecek bir şey yoksa null. Veritabanına yazmaz. */
async function buildDigest(
  db: Db,
  hh: typeof household.$inferSelect,
  u: typeof user.$inferSelect,
  alerts: AlertRow[],
  now: Date,
  settingsUrl: string,
  globalCatalog?: () => Promise<CatalogItem[]>,
) {
  const today = todayInTz(hh.timezone, now);
  const globalItems = globalCatalog ? await globalCatalog() : undefined;
  const [model, lots, rates] = await Promise.all([loadHouseholdModel(db, hh.id, { globalItems }), listLots(db, hh.id, today), loadUseRates(db, hh.id)]);
  const plan = primaryPlan(model);
  let score: number | null = null;
  let criticalScore: number | null = null;
  let delta: number | null = null;
  if (plan) {
    const snaps = await db
      .select()
      .from(scoreSnapshot)
      .where(and(eq(scoreSnapshot.householdId, hh.id), eq(scoreSnapshot.planId, plan.id), gte(scoreSnapshot.on, addDays(today, -8))))
      .orderBy(desc(scoreSnapshot.on));
    if (snaps[0]) {
      score = snaps[0].score;
      criticalScore = snaps[0].criticalScore;
      const weekAgo = snaps.find((s) => s.on <= addDays(today, -7));
      if (weekAgo) delta = snaps[0].score - weekAgo.score;
    }
  }
  const usePlan = buildUsePlan(
    lots.map((r) => ({
      id: r.lot.id,
      slug: r.item.slug,
      name: r.title,
      category: r.item.category,
      quantity: r.lot.quantity,
      unit: r.lot.unit,
      kcalPerPack: r.product?.kcalPerPack ?? r.item.kcalPerPack,
      dateType: r.lot.dateType,
      expiry: r.effectiveExpiry,
    })),
    today,
    planSettingsOf(model, today, rates),
  );
  const use = digestUse(lots, usePlan, alerts);
  const listed = new Set([...use.expired.rows, ...use.now.rows, ...use.replace.rows].map((r) => r.lotId));
  const included = alerts.filter((a) => USE_RULES.includes(a.rule) && a.subjectId && listed.has(a.subjectId));

  const urgent: DigestSection[] = [];
  const sections: DigestSection[] = [];
  for (const s of SECTION_RULES) {
    const rows = alerts.filter((a) => s.rules.includes(a.rule));
    if (!rows.length) continue;
    const shown = rows.slice(0, s.max);
    included.push(...shown);
    const plans = new Set(rows.map((a) => a.payload?.planId));
    (s.urgent ? urgent : sections).push({
      title: s.title,
      more: rows.length - shown.length || undefined,
      ...(s.stock
        ? { lines: shown.map((a) => stockLine(a, plans.size > 1)) }
        : { items: shown.map((a) => ({ title: tidyTitle(a.title), message: alertMessage(a), severity: a.severity, actions: [] })) }),
    });
  }
  // Özet asıl içeriği; dayanıklılık hesabı başarısız olursa özet yine gönderilir.
  const autonomy = await getAutonomy(db, model, today)
    .then(autonomyDigest)
    .catch(() => [] as DigestAutonomy[]);
  if (score === null && !included.length && !use.now.rows.length && !use.next.length) return null;
  const unsubscribe = newActionToken({ householdId: hh.id, userId: u.id, alertId: null, action: "unsubscribe" }, now);
  return {
    subject: digestSubject(use, score),
    included,
    unsubscribe,
    react: DigestEmail({
      householdName: hh.name,
      dateText: formatDateTr(today),
      score,
      criticalScore,
      delta,
      use,
      urgent,
      sections,
      autonomy,
      baseUrl: env.appUrl,
      settingsUrl,
      unsubscribeUrl: unsubscribe.url,
    }),
  };
}
