/**
 * E-posta dağıtıcısı (SPEC §7.3–7.4): açık uyarıları üye bazında anlık e-postaya ya da haftalık özete koyar.
 *
 * - Bildirim ayarları kişiseldir (membership.notify); kim neyi aldı `alert_delivery` tablosunda.
 * - Aynı çalıştırmadaki tüm anlık uyarılar üye başına tek e-postada toplanır.
 * - E-postadaki düğmeler imzalı (rastgele belirteç, veritabanında yalnızca HMAC özeti), tek kullanımlık, 7 gün geçerli.
 */
import { createHash, createHmac, randomBytes } from "node:crypto";
import { and, desc, eq, gte, inArray } from "drizzle-orm";
import { type InstantDecision, instantDecision, isDigestDue } from "@/lib/alerts";
import { addDays, todayInTz } from "@/lib/dates";
import type { Db } from "@/lib/db/client";
import { type AlertRow, alert, alertDelivery, emailActionToken, household, membership, scoreSnapshot, user } from "@/lib/db/schema";
import { type DigestSection, DigestEmail, type EmailAlertItem, InstantAlertEmail } from "@/lib/email/templates/alerts";
import { sendEmail } from "@/lib/email/send";
import { env } from "@/lib/env";
import { formatNumber } from "@/lib/i18n/tr";
import { resolveNotify } from "@/lib/notify";
import { consumeFirst, listLots } from "./inventory";
import { primaryPlan, loadHouseholdModel } from "./model";

const TOKEN_TTL_MS = 7 * 86_400_000;
export type EmailActionKind = "consume" | "snooze7" | "add_to_list" | "unsubscribe";

/**
 * Belirteç özeti: EMAIL_ACTION_SECRET (yoksa BETTER_AUTH_SECRET) ile HMAC-SHA256 imzası. Veritabanında yalnızca bu
 * özet tutulur; anahtar değişirse gönderilmiş düğmeler geçersiz olur.
 */
export function hashToken(token: string) {
  return env.emailActionSecret
    ? createHmac("sha256", env.emailActionSecret).update(token).digest("hex")
    : createHash("sha256").update(token).digest("hex");
}

export async function createActionToken(
  db: Db,
  t: { householdId: string; userId: string; alertId: string | null; action: EmailActionKind; subjectId?: string | null },
  now = new Date(),
) {
  const token = randomBytes(24).toString("base64url");
  await db.insert(emailActionToken).values({
    tokenHash: hashToken(token),
    householdId: t.householdId,
    userId: t.userId,
    alertId: t.alertId,
    action: t.action,
    subjectId: t.subjectId ?? null,
    expiresAt: new Date(now.getTime() + TOKEN_TTL_MS),
  });
  return `${env.appUrl}/api/email-action/${token}`;
}

function alertMessage(a: AlertRow): string | null {
  return typeof a.payload?.message === "string" ? a.payload.message : null;
}

async function alertActions(db: Db, a: AlertRow, userId: string, now: Date) {
  const base = { householdId: a.householdId, userId, alertId: a.id };
  const out: { label: string; href: string }[] = [];
  if (a.subjectType === "lot" && (a.rule.startsWith("EXPIR") || a.rule === "NO_DATE")) {
    if (a.rule !== "NO_DATE") out.push({ label: "Tüketildi", href: await createActionToken(db, { ...base, action: "consume", subjectId: a.subjectId }, now) });
    out.push({ label: "Yenisini listeye ekle", href: await createActionToken(db, { ...base, action: "add_to_list", subjectId: a.subjectId }, now) });
  } else if (a.subjectType === "target") {
    out.push({ label: "Listeye ekle", href: await createActionToken(db, { ...base, action: "add_to_list", subjectId: a.subjectId }, now) });
  }
  out.push({ label: "7 gün ertele", href: await createActionToken(db, { ...base, action: "snooze7" }, now) });
  return out;
}

export interface DispatchResult {
  instantEmails: number;
  digestEmails: number;
  alertsSent: number;
}

export async function dispatchHousehold(db: Db, householdId: string, now = new Date()): Promise<DispatchResult> {
  const [hh] = await db.select().from(household).where(eq(household.id, householdId));
  if (!hh) return { instantEmails: 0, digestEmails: 0, alertsSent: 0 };
  const tz = hh.timezone;
  const members = await db
    .select({ m: membership, u: user })
    .from(membership)
    .innerJoin(user, eq(user.id, membership.userId))
    .where(eq(membership.householdId, householdId));
  const alerts = (
    await db
      .select()
      .from(alert)
      .where(and(eq(alert.householdId, householdId), inArray(alert.state, ["open", "notified", "snoozed"])))
  ).filter((a) => a.state !== "snoozed" || (a.snoozeUntil != null && a.snoozeUntil <= now));
  const ids = alerts.map((a) => a.id);
  const deliveries = ids.length ? await db.select().from(alertDelivery).where(inArray(alertDelivery.alertId, ids)) : [];
  // Günlük sınır için: bugün (yerel) gönderilen anlık e-postaların kuralları.
  const dayStart = new Date(now.getTime() - 36 * 3_600_000);
  const recent = await db
    .select({ d: alertDelivery, rule: alert.rule })
    .from(alertDelivery)
    .innerJoin(alert, eq(alert.id, alertDelivery.alertId))
    .where(and(eq(alert.householdId, householdId), eq(alertDelivery.channel, "instant"), gte(alertDelivery.sentAt, dayStart)));

  const settingsUrl = `${env.appUrl}/ayarlar/bildirimler`;
  const result: DispatchResult = { instantEmails: 0, digestEmails: 0, alertsSent: 0 };
  const notifiedIds = new Set<string>();

  for (const { m, u } of members) {
    const settings = resolveNotify(m.notify);
    if (settings.unsubscribed) continue;
    const mine = deliveries.filter((d) => d.userId === u.id);

    // --- Anlık ---
    const toSend: AlertRow[] = [];
    for (const a of alerts) {
      if (a.channel !== "instant") continue;
      const prev = mine.find((d) => d.alertId === a.id && d.channel === "instant");
      const delivered = !!prev && prev.sentAt >= a.firstSeenAt;
      const lastSame = recent
        .filter((r) => r.d.userId === u.id && r.rule === a.rule)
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
      const items: EmailAlertItem[] = [];
      for (const a of others) {
        items.push({ title: a.title, message: alertMessage(a), severity: a.severity, actions: await alertActions(db, a, u.id, now) });
      }
      if (critical.length) {
        const lines = critical.slice(0, 12).map((a) => {
          const p = a.payload as { name?: string; gap?: number; unit?: string; planName?: string };
          return `• ${p.name ?? a.title} — eksik ${formatNumber(p.gap ?? 0, 2)} ${p.unit ?? ""}${p.planName ? ` (${p.planName})` : ""}`;
        });
        if (critical.length > 12) lines.push(`ve ${critical.length - 12} kalem daha`);
        items.unshift({
          title: critical.length === 1 ? critical[0].title : `Kritik eksikler (${critical.length})`,
          message: lines.join("\n"),
          severity: "high",
          actions: [{ label: "Eksikleri gör ve listeye ekle", href: `${env.appUrl}/plan?goster=kritik` }],
        });
      }
      const sent = [...critical, ...others];
      const unsubscribeUrl = await createActionToken(db, { householdId, userId: u.id, alertId: null, action: "unsubscribe" }, now);
      const subject = items.length === 1 ? `[Kiler] ${items[0].title}` : `[Kiler] ${items.length} uyarı: ${items[0].title}`;
      const res = await sendEmail({
        db,
        to: u.email,
        subject,
        kind: "alert",
        react: InstantAlertEmail({ householdName: hh.name, items, appUrl: `${env.appUrl}/pano`, settingsUrl, unsubscribeUrl }),
        headers: { "List-Unsubscribe": `<${unsubscribeUrl}>` },
      });
      if (res.ok) {
        result.instantEmails++;
        result.alertsSent += sent.length;
        await recordDeliveries(db, sent, u.id, "instant", now);
        for (const a of sent) notifiedIds.add(a.id);
      }
    }

    // --- Haftalık özet ---
    if (isDigestDue(now, settings, m.lastDigestAt, tz)) {
      const sent = await sendDigest(db, hh, u, alerts, now, settingsUrl);
      if (sent) {
        result.digestEmails++;
        await recordDeliveries(db, sent, u.id, "digest", now);
        for (const a of sent) notifiedIds.add(a.id);
      }
      await db
        .update(membership)
        .set({ lastDigestAt: now })
        .where(and(eq(membership.householdId, householdId), eq(membership.userId, u.id)));
    }
  }

  if (notifiedIds.size) {
    await db
      .update(alert)
      .set({ state: "notified", lastNotifiedAt: now })
      .where(and(inArray(alert.id, [...notifiedIds]), inArray(alert.state, ["open", "snoozed"])));
  }
  return result;
}

async function recordDeliveries(db: Db, alerts: AlertRow[], userId: string, channel: "instant" | "digest", now: Date) {
  if (!alerts.length) return;
  await db
    .insert(alertDelivery)
    .values(alerts.map((a) => ({ alertId: a.id, userId, channel, sentAt: now })))
    .onConflictDoUpdate({ target: [alertDelivery.alertId, alertDelivery.userId, alertDelivery.channel], set: { sentAt: now } });
}

const SECTION_RULES: { title: string; rules: string[] }[] = [
  { title: "Tarihi geçenler", rules: ["EXPIRED_STT", "EXPIRED_SKT", "EXPIRED_TETT"] },
  { title: "Tarihi yaklaşanlar", rules: ["EXPIRY_SOON"] },
  { title: "Kritik eksikler", rules: ["MISSING_CRITICAL"] },
  { title: "Zamanı gelen kontroller", rules: ["CHECK_DUE"] },
  { title: "Mevsim", rules: ["SEASON_WINTER", "SEASON_SUMMER", "LOCATION_RISK"] },
  { title: "Diğer", rules: ["CHILD_REACH", "AGE_MILESTONE", "ORDER_DUE", "NO_DATE", "BELOW_TARGET"] },
];

async function sendDigest(
  db: Db,
  hh: typeof household.$inferSelect,
  u: typeof user.$inferSelect,
  alerts: AlertRow[],
  now: Date,
  settingsUrl: string,
): Promise<AlertRow[] | null> {
  const today = todayInTz(hh.timezone, now);
  const model = await loadHouseholdModel(db, hh.id);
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
  const sections: DigestSection[] = [];
  const included: AlertRow[] = [];
  for (const s of SECTION_RULES) {
    const rows = alerts.filter((a) => s.rules.includes(a.rule));
    const shown = rows.slice(0, s.title === "Diğer" ? 5 : 8);
    included.push(...shown);
    const items: EmailAlertItem[] = [];
    for (const a of shown) items.push({ title: a.title, message: alertMessage(a), severity: a.severity, actions: [] });
    sections.push({ title: s.title, items, more: rows.length - shown.length || undefined });
  }
  const lots = await listLots(db, hh.id, today);
  const first = consumeFirst(lots, 5).map(
    (r) => `${r.title} — ${formatNumber(r.lot.quantity, 2)} ${r.lot.unit}${r.location ? ` — ${r.location.name}` : ""}${r.effectiveExpiry ? ` — ${r.effectiveExpiry}` : ""}`,
  );
  if (score === null && !included.length && !first.length) return null;
  const unsubscribeUrl = await createActionToken(db, { householdId: hh.id, userId: u.id, alertId: null, action: "unsubscribe" }, now);
  const res = await sendEmail({
    db,
    to: u.email,
    subject: `[Kiler] Haftalık özet${score != null ? ` — hazırlık %${Math.round(score * 100)}` : ""}`,
    kind: "digest",
    react: DigestEmail({
      householdName: hh.name,
      score,
      criticalScore,
      delta,
      planName: plan?.name ?? null,
      sections,
      consumeFirst: first,
      appUrl: `${env.appUrl}/pano`,
      settingsUrl,
      unsubscribeUrl,
    }),
    headers: { "List-Unsubscribe": `<${unsubscribeUrl}>` },
  });
  return res.ok ? included : null;
}
