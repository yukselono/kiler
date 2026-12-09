/**
 * Takvim beslemesi yetkisi: belirteç yalnızca özetiyle saklanır; besleme yalnızca sahibinin üye olduğu
 * hanelerin verisini içerir; üyelik bitince veri çıkar; yenileme/silme eski bağlantıyı geçersiz kılar.
 */
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";
import {
  buildCalendarFeed,
  deleteFeed,
  FEED_TOKEN_RE,
  getFeedStatus,
  hashFeedToken,
  resolveFeedToken,
  rotateFeedToken,
} from "@/lib/services/calendar";
import { addMember, createTestDb, makeHousehold, makeUser } from "../settings/db";

const APP = "https://kiler.test";
const NOW = new Date("2026-12-09T09:00:00Z");

let db: Db;
let alice: { id: string };
let bob: { id: string };
let homeA: { id: string };
let homeB: { id: string };

async function addLot(householdId: string, name: string, expiresOn: string) {
  const [item] = await db
    .insert(schema.catalogItem)
    .values({ slug: `x-${randomUUID()}`, name, category: "Gıda", unit: "adet", dateTypeDefault: "TETT", householdId })
    .returning();
  const [l] = await db
    .insert(schema.lot)
    .values({ householdId, catalogItemId: item.id, quantity: 2, unit: "adet", dateType: "TETT", expiresOn, datePrecision: "day" })
    .returning();
  return l;
}

beforeAll(async () => {
  ({ db } = await createTestDb());
  alice = await makeUser(db);
  bob = await makeUser(db);
  homeA = await makeHousehold(db, alice, { name: "Alice evi" });
  homeB = await makeHousehold(db, bob, { name: "Bob evi" });
  await addLot(homeA.id, "Alice konservesi", "2027-02-01");
  await addLot(homeB.id, "Bob konservesi", "2027-02-01");
  await db.insert(schema.person).values({ householdId: homeB.id, nickname: "Bobun bebeği", birthDate: "2026-09-01" });
});

describe("takvim belirteci", () => {
  it("yalnızca SHA-256 özeti saklanır; düz belirteç biçimi", async () => {
    const token = await rotateFeedToken(db, alice.id, NOW);
    expect(token).toMatch(FEED_TOKEN_RE);
    const [row] = await db.select().from(schema.calendarFeed).where(eq(schema.calendarFeed.userId, alice.id));
    expect(row.tokenHash).toBe(hashFeedToken(token));
    expect(row.tokenHash).not.toContain(token);
    expect(JSON.stringify(row)).not.toContain(token);
    expect(await resolveFeedToken(db, token, NOW)).toBe(alice.id);
    expect((await getFeedStatus(db, alice.id))?.lastAccessedAt).toEqual(NOW);
  });

  it("bilinmeyen ya da biçimsiz belirteç → null", async () => {
    expect(await resolveFeedToken(db, "A".repeat(43))).toBeNull();
    expect(await resolveFeedToken(db, "kısa")).toBeNull();
    expect(await resolveFeedToken(db, "../../etc/passwd")).toBeNull();
    expect(await resolveFeedToken(db, `${"a".repeat(40)}'; drop table user; --`)).toBeNull();
  });

  it("yenileme eski bağlantıyı geçersiz kılar; silme hepsini", async () => {
    const first = await rotateFeedToken(db, bob.id, NOW);
    const second = await rotateFeedToken(db, bob.id, NOW);
    expect(second).not.toBe(first);
    expect(await resolveFeedToken(db, first)).toBeNull();
    expect(await resolveFeedToken(db, second)).toBe(bob.id);
    await deleteFeed(db, bob.id);
    expect(await resolveFeedToken(db, second)).toBeNull();
    expect(await getFeedStatus(db, bob.id)).toBeNull();
  });
});

describe("besleme kapsamı", () => {
  it("yalnızca kullanıcının üye olduğu hanelerin verisi", async () => {
    const ics = await buildCalendarFeed(db, alice.id, APP, NOW);
    expect(ics).toContain("Alice konservesi");
    expect(ics).not.toContain("Bob konservesi");
    expect(ics).not.toContain("Bobun bebeği");
    expect(ics).toContain("X-WR-CALNAME:Kiler · Alice evi");
  });

  it("izleyici olarak eklenince o hane de görünür (hane adıyla); üyelik bitince çıkar", async () => {
    await addMember(db, homeB.id, alice.id, "viewer");
    const both = await buildCalendarFeed(db, alice.id, APP, NOW);
    expect(both).toContain("[Bob evi] Tarihi doluyor: Bob konservesi");
    expect(both).toContain("[Bob evi] Bobun bebeği 4 aylık oldu");
    expect(both).toContain("[Alice evi] Tarihi doluyor: Alice konservesi");

    await db.delete(schema.membership).where(eq(schema.membership.userId, alice.id));
    const none = await buildCalendarFeed(db, alice.id, APP, NOW);
    expect(none).not.toContain("konservesi");
    expect(none).toContain("BEGIN:VCALENDAR");
    expect(none).not.toContain("BEGIN:VEVENT");
  });

  it("kullanıcı silinince belirteç de silinir", async () => {
    const carol = await makeUser(db);
    const token = await rotateFeedToken(db, carol.id, NOW);
    await db.delete(schema.user).where(eq(schema.user.id, carol.id));
    expect(await resolveFeedToken(db, token)).toBeNull();
  });
});
