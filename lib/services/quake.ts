/**
 * Deprem sonrası kontrol (SPEC §5.18): deprem verisini saklama, yakındaki hanelere uyarı ve anlık bildirim,
 * "İyiyim / Yardım lazım" durumları ve sayfa verisi.
 *
 * Konum yalnızca hanenin il merkezidir (household.lat/lon); dış servislere hiçbir hane bilgisi gitmez.
 */
import { and, desc, eq, gte, inArray, isNotNull, lt, or } from "drizzle-orm";
import { badgeCount } from "@/lib/alerts/badge";
import { toAlertFields } from "@/lib/alerts/dedupe";
import { QUAKE_THRESHOLD, quakeCandidate } from "@/lib/alerts/rules/quake";
import type { AlertQuake } from "@/lib/alerts/types";
import type { Db } from "@/lib/db/client";
import { alert, alertDelivery, household, membership, type Quake, quake, quakeCheckin, user } from "@/lib/db/schema";
import { resolveNotify } from "@/lib/notify";
import { type PushConfig, type PushMessage, pushConfig } from "@/lib/push/send";
import {
  distanceKm,
  formatQuakeTime,
  isFeltNearby,
  QUAKE_ACTIVE_HOURS,
  QUAKE_FETCH_MIN_MAG,
  QUAKE_LIST_DAYS,
  QUAKE_LIST_KM,
  QUAKE_MIN_MAG,
  QUAKE_PUSH_MAX_AGE_HOURS,
  type QuakeEvent,
  quakePlace,
  quakeTitle,
  sameEvent,
} from "@/lib/quake/felt";
import { fetchRecentQuakes } from "@/lib/quake/sources";
import { deliverPush, subscriptionsForHousehold } from "./push";
import { householdCoord } from "./weather";

const HOUR = 3_600_000;
/** Her çalıştırmada geriye dönük çekilen süre: kaçırılan çalıştırmaları kapatır */
export const QUAKE_FETCH_HOURS = 24;
/** Bundan eski depremler (ve durumları) silinir */
export const QUAKE_RETENTION_DAYS = 30;

export type QuakeCheckinStatus = "safe" | "help";

/** Kullanıcıya gösterilebilecek hata (sunucu işlemi UserError'a çevirir). */
export class QuakeError extends Error {}

interface Located {
  lat: number | null;
  lon: number | null;
  city: string | null;
}

function toAlertQuake(q: Quake, km: number): AlertQuake {
  return {
    id: q.id,
    source: q.source,
    occurredAt: q.occurredAt.toISOString(),
    magnitude: q.magnitude,
    distanceKm: km,
    depthKm: q.depthKm,
    place: quakePlace(q),
  };
}

/** Uyarı durumu için: son 72 saatte hanenin il merkezine yakın, hissedilmiş olabilecek depremler. */
export async function loadAlertQuakes(db: Db, hh: Located, now: Date = new Date()): Promise<AlertQuake[]> {
  const c = householdCoord(hh);
  if (!c) return [];
  const rows = await db
    .select()
    .from(quake)
    .where(and(gte(quake.occurredAt, new Date(now.getTime() - QUAKE_ACTIVE_HOURS * HOUR)), gte(quake.magnitude, QUAKE_MIN_MAG)));
  const out: AlertQuake[] = [];
  for (const q of rows) {
    const km = distanceKm(c.lat, c.lon, q.lat, q.lon);
    if (isFeltNearby(q.magnitude, km)) out.push(toAlertQuake(q, km));
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Zamanlanmış iş                                                      */
/* ------------------------------------------------------------------ */

export interface QuakeSyncResult {
  source: "afad" | "emsc" | null;
  fetched: number;
  stored: number;
  /** Yeni açılan deprem uyarısı (hane × deprem) */
  alerts: number;
  /** Bildirim gönderilen kullanıcı sayısı */
  notified: number;
  purged: number;
  error?: string;
}

export interface QuakeSyncOptions {
  now?: Date;
  fetchImpl?: typeof fetch;
  /** Testler için; verilmezse ortamdan */
  pushConfig?: PushConfig | null;
  /** Testler için: veri kaynağı yerine bu depremler */
  events?: QuakeEvent[];
  /** Testler için: bildirim hizmetine giden istekler */
  pushFetch?: typeof fetch;
}

/** Depremleri kaydeder; aynı depremin diğer kaynaktaki kopyası (önce hangisi geldiyse o kalır) atlanır. */
async function storeQuakes(db: Db, events: QuakeEvent[], now: Date): Promise<number> {
  if (!events.length) return 0;
  const since = new Date(Math.min(...events.map((e) => e.occurredAt.getTime())) - 5 * 60_000);
  const known = await db.select().from(quake).where(gte(quake.occurredAt, since));
  let stored = 0;
  for (const e of events) {
    const same = known.find((k) => k.id === e.id);
    if (!same && known.some((k) => k.source !== e.source && sameEvent(k, e))) continue;
    const values = {
      id: e.id,
      source: e.source,
      occurredAt: e.occurredAt,
      lat: e.lat,
      lon: e.lon,
      depthKm: e.depthKm,
      magnitude: e.magnitude,
      magType: e.magType,
      place: e.place,
      province: e.province,
      fetchedAt: now,
    };
    // Kurumlar büyüklüğü ve yeri ilk dakikalarda düzeltebilir: güncellenir.
    await db
      .insert(quake)
      .values(values)
      .onConflictDoUpdate({
        target: quake.id,
        set: { occurredAt: e.occurredAt, lat: e.lat, lon: e.lon, depthKm: e.depthKm, magnitude: e.magnitude, magType: e.magType, place: e.place, province: e.province, fetchedAt: now },
      });
    if (!same) known.push({ ...values, fetchedAt: now });
    stored++;
  }
  return stored;
}

function quakePushMessage(q: AlertQuake, householdName: string, tz: string, badge: number): PushMessage {
  return {
    title: `Deprem: ${quakeTitle(q.magnitude, q.distanceKm)}`,
    body: `${q.place}, ${formatQuakeTime(new Date(q.occurredAt), tz)}.\nHerkes iyi mi? Durumunuzu bildirin, gaz ve su kontrolü listesini açın.\n${householdName}`,
    tag: `kiler-deprem-${q.id}`.slice(0, 64),
    url: `/deprem?d=${encodeURIComponent(q.id)}`,
    badge,
  };
}

/**
 * Zamanlanmış iş (/api/cron/deprem, ~15 dk'da bir): son 24 saatin M4+ depremlerini çeker ve saklar; son 72 saatte
 * hanenin il merkezine yakın, hissedilecek büyüklükteki her deprem için uyarı açar. Deprem 3 saatten yeniyse
 * deprem bildirimini açık tutan üyelere anlık bildirim gider (sessiz saatlerde de). Her kullanıcıya bir deprem için
 * tek bildirim: gönderim kaydı (alert_delivery, kanal "push") önce yazılır.
 */
export async function syncQuakes(db: Db, opts: QuakeSyncOptions = {}): Promise<QuakeSyncResult> {
  const now = opts.now ?? new Date();
  const result: QuakeSyncResult = { source: null, fetched: 0, stored: 0, alerts: 0, notified: 0, purged: 0 };

  let events: QuakeEvent[];
  if (opts.events) {
    events = opts.events;
  } else {
    try {
      const r = await fetchRecentQuakes({ since: new Date(now.getTime() - QUAKE_FETCH_HOURS * HOUR), until: now, minMag: QUAKE_FETCH_MIN_MAG, fetchImpl: opts.fetchImpl });
      result.source = r.source;
      events = r.events;
    } catch (err) {
      // Veri alınamazsa yine de saklanmış depremler için uyarılar denetlenir.
      result.error = (err as Error).message;
      events = [];
    }
  }
  result.fetched = events.length;
  result.stored = await storeQuakes(db, events, now);

  const active = await db
    .select()
    .from(quake)
    .where(and(gte(quake.occurredAt, new Date(now.getTime() - QUAKE_ACTIVE_HOURS * HOUR)), gte(quake.magnitude, QUAKE_MIN_MAG)))
    .orderBy(quake.occurredAt);
  if (active.length) {
    // Konum: Ayarlar'da seçilen il (lat/lon), yoksa karşılamada girilen il adından il merkezi.
    const households = await db
      .select({ id: household.id, name: household.name, lat: household.lat, lon: household.lon, city: household.city, timezone: household.timezone })
      .from(household)
      .where(or(isNotNull(household.lat), isNotNull(household.city)));
    const push = opts.pushConfig === undefined ? pushConfig() : opts.pushConfig;
    for (const hh of households) {
      const c = householdCoord(hh);
      if (!c) continue;
      const felt = active
        .map((q) => ({ q, km: distanceKm(c.lat, c.lon, q.lat, q.lon) }))
        .filter(({ q, km }) => isFeltNearby(q.magnitude, km));
      for (const { q, km } of felt) {
        const aq = toAlertQuake(q, km);
        const candidate = quakeCandidate(aq, hh.timezone);
        const created = await db
          .insert(alert)
          .values({ ...toAlertFields(candidate, now, hh.timezone), householdId: hh.id, state: "open", firstSeenAt: now, lastSeenAt: now })
          .onConflictDoNothing()
          .returning({ id: alert.id });
        result.alerts += created.length;
        if (!push || now.getTime() - q.occurredAt.getTime() > QUAKE_PUSH_MAX_AGE_HOURS * HOUR) continue;
        result.notified += await notifyHousehold(db, hh, aq, push, now, opts.pushFetch);
      }
    }
  }

  const purged = await db
    .delete(quake)
    .where(lt(quake.occurredAt, new Date(now.getTime() - QUAKE_RETENTION_DAYS * 24 * HOUR)))
    .returning({ id: quake.id });
  result.purged = purged.length;
  return result;
}

/** Hanenin bildirim isteyen üyelerine (henüz gönderilmediyse) deprem bildirimi. Gönderilen kullanıcı sayısı. */
async function notifyHousehold(
  db: Db,
  hh: { id: string; name: string; timezone: string },
  q: AlertQuake,
  push: PushConfig,
  now: Date,
  fetchImpl?: typeof fetch,
): Promise<number> {
  const [row] = await db
    .select({ id: alert.id })
    .from(alert)
    .where(and(eq(alert.householdId, hh.id), eq(alert.rule, "QUAKE_NEARBY"), eq(alert.subjectType, "quake"), eq(alert.subjectId, q.id), eq(alert.threshold, QUAKE_THRESHOLD)));
  if (!row) return 0;
  const members = await db.select({ userId: membership.userId, notify: membership.notify }).from(membership).where(eq(membership.householdId, hh.id));
  const wanted = members.filter((m) => {
    const n = resolveNotify(m.notify);
    return n.push && n.quake;
  });
  if (!wanted.length) return 0;
  const subs = await subscriptionsForHousehold(db, hh.id, wanted.map((m) => m.userId));
  const open = await db
    .select({ channel: alert.channel, rule: alert.rule })
    .from(alert)
    .where(and(eq(alert.householdId, hh.id), inArray(alert.state, ["open", "notified"])));
  const message = quakePushMessage(q, hh.name, hh.timezone, badgeCount(open));
  let notified = 0;
  for (const m of wanted) {
    const mine = subs.filter((s) => s.userId === m.userId);
    if (!mine.length) continue;
    // Önce kayıt: aynı deprem için ikinci çalıştırma (ya da eşzamanlı çalıştırma) yeniden göndermez.
    const claimed = await db
      .insert(alertDelivery)
      .values({ alertId: row.id, userId: m.userId, channel: "push", sentAt: now })
      .onConflictDoNothing()
      .returning({ userId: alertDelivery.userId });
    if (!claimed.length) continue;
    const res = await deliverPush(db, mine, message, { config: push, urgency: "high", now, fetchImpl });
    if (res.sent > 0) notified++;
  }
  return notified;
}

/* ------------------------------------------------------------------ */
/* Durum bildirimi                                                     */
/* ------------------------------------------------------------------ */

const statusText: Record<QuakeCheckinStatus, string> = { safe: "İyiyim", help: "Yardım lazım" };

/**
 * Üyenin bu deprem için durumu (son durum geçerli). Durum değiştiyse hanenin diğer üyelerine (anlık bildirimi
 * açık olanlara) bildirim gider. Deprem son 7 gün içinde olmalı.
 */
export async function setQuakeCheckin(
  db: Db,
  householdId: string,
  userId: string,
  quakeId: string,
  status: QuakeCheckinStatus,
  opts: { now?: Date; pushConfig?: PushConfig | null; pushFetch?: typeof fetch } = {},
): Promise<{ changed: boolean; notified: number }> {
  const now = opts.now ?? new Date();
  const [q] = await db
    .select()
    .from(quake)
    .where(and(eq(quake.id, quakeId), gte(quake.occurredAt, new Date(now.getTime() - QUAKE_LIST_DAYS * 24 * HOUR))));
  if (!q) throw new QuakeError("Deprem bulunamadı ya da bir haftadan eski.");
  const [prev] = await db
    .select({ status: quakeCheckin.status })
    .from(quakeCheckin)
    .where(and(eq(quakeCheckin.householdId, householdId), eq(quakeCheckin.quakeId, quakeId), eq(quakeCheckin.userId, userId)));
  await db
    .insert(quakeCheckin)
    .values({ householdId, quakeId, userId, status, at: now })
    .onConflictDoUpdate({ target: [quakeCheckin.householdId, quakeCheckin.quakeId, quakeCheckin.userId], set: { status, at: now } });
  if (prev?.status === status) return { changed: false, notified: 0 };

  const push = opts.pushConfig === undefined ? pushConfig() : opts.pushConfig;
  if (!push) return { changed: true, notified: 0 };
  const members = await db
    .select({ userId: membership.userId, notify: membership.notify, name: user.name, email: user.email, hhName: household.name })
    .from(membership)
    .innerJoin(user, eq(user.id, membership.userId))
    .innerJoin(household, eq(household.id, membership.householdId))
    .where(eq(membership.householdId, householdId));
  const me = members.find((m) => m.userId === userId);
  const others = members.filter((m) => m.userId !== userId && resolveNotify(m.notify).push);
  if (!others.length) return { changed: true, notified: 0 };
  const who = me?.name?.trim() || me?.email.split("@")[0] || "Bir üye";
  const subs = await subscriptionsForHousehold(db, householdId, others.map((m) => m.userId));
  if (!subs.length) return { changed: true, notified: 0 };
  const message: PushMessage = {
    title: `${who}: ${statusText[status]}`,
    body: `${quakePlace(q)} depremi sonrası durumunu bildirdi.${me?.hhName ? `\n${me.hhName}` : ""}`,
    tag: `kiler-durum-${userId.slice(0, 12)}-${quakeId}`.slice(0, 64),
    url: `/deprem?d=${encodeURIComponent(quakeId)}`,
  };
  const res = await deliverPush(db, subs, message, { config: push, urgency: status === "help" ? "high" : "normal", now, fetchImpl: opts.pushFetch });
  return { changed: true, notified: res.sent };
}

/* ------------------------------------------------------------------ */
/* Sayfa                                                               */
/* ------------------------------------------------------------------ */

export interface QuakeView {
  id: string;
  source: "afad" | "emsc";
  occurredAt: Date;
  magnitude: number;
  depthKm: number | null;
  place: string;
  distanceKm: number;
  felt: boolean;
}

export interface QuakeMemberStatus {
  userId: string;
  label: string;
  status: QuakeCheckinStatus | null;
  at: Date | null;
}

export interface QuakePageData {
  located: boolean;
  /** Gösterilen deprem: seçilen (?d=) ya da son 72 saatteki en yeni yakın deprem */
  active: QuakeView | null;
  /** Etkin deprem son 72 saatte mi (durum bildirimi açık) */
  activeRecent: boolean;
  recent: QuakeView[];
  members: QuakeMemberStatus[];
}

export async function quakePageData(db: Db, hh: { id: string } & Located, selectedId: string | null, now: Date = new Date()): Promise<QuakePageData> {
  const c = householdCoord(hh);
  if (!c) return { located: false, active: null, activeRecent: false, recent: [], members: [] };
  const since = new Date(now.getTime() - QUAKE_LIST_DAYS * 24 * HOUR);
  const rows = await db.select().from(quake).where(gte(quake.occurredAt, since)).orderBy(desc(quake.occurredAt));
  const views: QuakeView[] = rows.map((q) => {
    const km = distanceKm(c.lat, c.lon, q.lat, q.lon);
    return {
      id: q.id,
      source: q.source,
      occurredAt: q.occurredAt,
      magnitude: q.magnitude,
      depthKm: q.depthKm,
      place: quakePlace(q),
      distanceKm: km,
      felt: isFeltNearby(q.magnitude, km),
    };
  });
  const recentFrom = now.getTime() - QUAKE_ACTIVE_HOURS * HOUR;
  const active =
    (selectedId ? views.find((v) => v.id === selectedId) : undefined) ?? views.find((v) => v.felt && v.occurredAt.getTime() >= recentFrom) ?? null;
  const recent = views.filter((v) => v.distanceKm <= QUAKE_LIST_KM || v.felt).slice(0, 20);

  let members: QuakeMemberStatus[] = [];
  if (active) {
    const [people, checkins] = await Promise.all([
      db
        .select({ userId: user.id, name: user.name, email: user.email })
        .from(membership)
        .innerJoin(user, eq(user.id, membership.userId))
        .where(eq(membership.householdId, hh.id)),
      db
        .select()
        .from(quakeCheckin)
        .where(and(eq(quakeCheckin.householdId, hh.id), eq(quakeCheckin.quakeId, active.id))),
    ]);
    members = people
      .map((p) => {
        const c = checkins.find((x) => x.userId === p.userId);
        return { userId: p.userId, label: p.name?.trim() || p.email, status: c?.status ?? null, at: c?.at ?? null };
      })
      .sort((a, b) => a.label.localeCompare(b.label, "tr"));
  }
  return { located: true, active, activeRecent: !!active && active.occurredAt.getTime() >= recentFrom, recent, members };
}

/** Kişisel veri dışa aktarımı: kullanıcının deprem durum bildirimleri. */
export async function quakeCheckinsForExport(db: Db, userId: string) {
  const rows = await db
    .select({ householdId: quakeCheckin.householdId, quakeId: quakeCheckin.quakeId, status: quakeCheckin.status, at: quakeCheckin.at, place: quake.place, province: quake.province, occurredAt: quake.occurredAt, magnitude: quake.magnitude })
    .from(quakeCheckin)
    .innerJoin(quake, eq(quake.id, quakeCheckin.quakeId))
    .where(eq(quakeCheckin.userId, userId))
    .orderBy(desc(quakeCheckin.at));
  return rows.map((r) => ({
    householdId: r.householdId,
    quakeId: r.quakeId,
    quake: `M${r.magnitude} ${quakePlace(r)} (${r.occurredAt.toISOString()})`,
    status: r.status,
    at: r.at.toISOString(),
  }));
}

