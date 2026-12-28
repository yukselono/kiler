/**
 * Kişisel takvim (ICS) beslemesi: üye başına gizli belirteç, yalnızca SHA-256 özeti saklanır.
 * Besleme, belirtecin sahibi olan kullanıcının üye olduğu TÜM hanelerin (rolü ne olursa olsun; izleyiciler
 * de okuyabilir) son tarihlerini, kontrollerini, mevsim geçişlerini, sipariş teslimlerini ve yaş dönümlerini
 * içerir. Üyelik bitince o hanenin verisi beslemeden çıkar. Next.js'e bağlı değildir.
 */
import { createHash, randomBytes } from "node:crypto";
import { and, eq, inArray, isNotNull, isNull, lt, or } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { calendarFeed, catalogItem, check, household, location, lot, membership, orderLine, orders, person, product } from "@/lib/db/schema";
import { buildFeedEvents, type FeedInput } from "@/lib/calendar/events";
import { buildIcs } from "@/lib/calendar/ics";
import { ageInMonths, DEFAULT_TZ, todayInTz } from "@/lib/dates";
import { mergeParams } from "@/lib/engine/params";
import { formatNumber } from "@/lib/i18n/tr";
import { productTitle } from "@/lib/inventory/title";

/** URL'deki belirteç biçimi (base64url, 32 bayt → 43 karakter) */
export const FEED_TOKEN_RE = /^[A-Za-z0-9_-]{32,64}$/;

export function hashFeedToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

function newToken(): string {
  return randomBytes(32).toString("base64url");
}

export interface FeedStatus {
  createdAt: Date;
  rotatedAt: Date;
  lastAccessedAt: Date | null;
}

export async function getFeedStatus(db: Db, userId: string): Promise<FeedStatus | null> {
  const [row] = await db
    .select({ createdAt: calendarFeed.createdAt, rotatedAt: calendarFeed.rotatedAt, lastAccessedAt: calendarFeed.lastAccessedAt })
    .from(calendarFeed)
    .where(eq(calendarFeed.userId, userId));
  return row ?? null;
}

/**
 * Bağlantı oluşturur ya da yeniler (eski bağlantı hemen geçersiz olur). Düz belirteç yalnızca burada döner;
 * veritabanında saklanmaz, sonradan gösterilemez.
 */
export async function rotateFeedToken(db: Db, userId: string, now: Date = new Date()): Promise<string> {
  const token = newToken();
  const tokenHash = hashFeedToken(token);
  await db
    .insert(calendarFeed)
    .values({ userId, tokenHash, rotatedAt: now })
    .onConflictDoUpdate({ target: calendarFeed.userId, set: { tokenHash, rotatedAt: now, lastAccessedAt: null } });
  return token;
}

export async function deleteFeed(db: Db, userId: string): Promise<void> {
  await db.delete(calendarFeed).where(eq(calendarFeed.userId, userId));
}

/** Belirteci kullanıcıya çözer; bilinmiyorsa null. Son erişim saatte bir güncellenir. */
export async function resolveFeedToken(db: Db, token: string, now: Date = new Date()): Promise<string | null> {
  if (!FEED_TOKEN_RE.test(token)) return null;
  const [row] = await db
    .select({ userId: calendarFeed.userId })
    .from(calendarFeed)
    .where(eq(calendarFeed.tokenHash, hashFeedToken(token)));
  if (!row) return null;
  const hourAgo = new Date(now.getTime() - 60 * 60 * 1000);
  await db
    .update(calendarFeed)
    .set({ lastAccessedAt: now })
    .where(and(eq(calendarFeed.userId, row.userId), or(isNull(calendarFeed.lastAccessedAt), lt(calendarFeed.lastAccessedAt, hourAgo))));
  return row.userId;
}

/** Kullanıcının üye olduğu hanelerin takvim verisi. */
export async function loadFeedInput(db: Db, userId: string, appUrl: string, now: Date = new Date()): Promise<FeedInput & { timezone: string }> {
  const hhRows = await db
    .select({ hh: household })
    .from(membership)
    .innerJoin(household, eq(household.id, membership.householdId))
    .where(eq(membership.userId, userId))
    .orderBy(household.name);
  const timezone = hhRows[0]?.hh.timezone || DEFAULT_TZ;
  const today = todayInTz(timezone, now);
  const ids = hhRows.map((r) => r.hh.id);
  if (ids.length === 0) return { households: [], lots: [], checks: [], orderLines: [], people: [], today, appUrl, timezone };

  const [lotRows, checkRows, orderRows, people] = await Promise.all([
    db
      .select({ lot, itemName: catalogItem.name, brand: product.brand, productName: product.name, locationName: location.name })
      .from(lot)
      .innerJoin(catalogItem, eq(catalogItem.id, lot.catalogItemId))
      .leftJoin(product, eq(product.id, lot.productId))
      .leftJoin(location, eq(location.id, lot.locationId))
      .where(and(inArray(lot.householdId, ids), inArray(lot.status, ["active", "opened", "in_bag"]))),
    db
      .select({ check, itemName: catalogItem.name, locationName: location.name })
      .from(check)
      .leftJoin(catalogItem, eq(catalogItem.id, check.catalogItemId))
      .leftJoin(location, eq(location.id, check.locationId))
      .where(and(inArray(check.householdId, ids), isNotNull(check.nextDueOn))),
    db
      .select({ line: orderLine, order: orders })
      .from(orderLine)
      .innerJoin(orders, eq(orders.id, orderLine.orderId))
      .where(and(inArray(orders.householdId, ids), isNotNull(orderLine.eta), isNull(orderLine.receivedOn), inArray(orders.status, ["placed", "shipped"]))),
    db
      .select({ id: person.id, householdId: person.householdId, nickname: person.nickname, birthDate: person.birthDate, usesDiapers: person.usesDiapers })
      .from(person)
      .where(inArray(person.householdId, ids)),
  ]);

  return {
    households: hhRows.map(({ hh }) => ({
      id: hh.id,
      name: hh.name,
      seasonWinterStart: hh.seasonWinterStart,
      seasonSummerStart: hh.seasonSummerStart,
      hasSmallChild: people.some((p) => p.householdId === hh.id && ageInMonths(p.birthDate, today) < 36),
      heatMultiplierText: formatNumber(mergeParams(hh.params).water.heatMultiplier, 2),
    })),
    lots: lotRows.map((r) => ({
      id: r.lot.id,
      householdId: r.lot.householdId,
      title: r.productName ? productTitle({ brand: r.brand, name: r.productName }) : r.itemName,
      quantity: r.lot.quantity,
      unit: r.lot.unit,
      status: r.lot.status,
      dateType: r.lot.dateType,
      expiresOn: r.lot.expiresOn,
      datePrecision: r.lot.datePrecision,
      openedOn: r.lot.openedOn,
      useWithinDaysAfterOpen: r.lot.useWithinDaysAfterOpen,
      locationName: r.locationName,
    })),
    checks: checkRows.map((r) => ({
      id: r.check.id,
      householdId: r.check.householdId,
      kind: r.check.kind,
      nextDueOn: r.check.nextDueOn as string,
      subject: r.itemName ?? r.locationName ?? null,
    })),
    orderLines: orderRows.map((r) => ({
      id: r.line.id,
      householdId: r.order.householdId,
      title: r.line.title,
      eta: r.line.eta as string,
      site: r.order.site,
      orderNo: r.order.orderNo,
    })),
    people,
    today,
    appUrl,
    timezone,
  };
}

/** ICS metni (text/calendar). */
export async function buildCalendarFeed(db: Db, userId: string, appUrl: string, now: Date = new Date()): Promise<string> {
  const input = await loadFeedInput(db, userId, appUrl, now);
  return buildIcs({
    name: input.households.length === 1 ? `Kiler · ${input.households[0].name}` : "Kiler",
    description: "Son tarihler, kontroller, mevsim geçişleri, sipariş teslimleri ve yaş dönümleri.",
    timezone: input.timezone,
    events: buildFeedEvents(input),
    now,
  });
}
