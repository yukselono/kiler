/** Günlük temizlik: yalnızca eskimiş kayıtlar silinir; küçük partiler; idempotent; yarıda kalırsa devam eder. */
import type { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";
import { purgeExpired, purgeTargets } from "@/lib/services/purge";
import { createImportTestDb, makeHouseholdFixture } from "../import/db";
import { DAY, NOW } from "./helpers";

let db: Db;
let client: PGlite;

beforeAll(async () => {
  ({ db, client } = await createImportTestDb());
});
afterAll(async () => {
  await client.close();
});

const ago = (days: number) => new Date(NOW.getTime() - days * DAY);
const ids = <T extends Record<string, unknown>>(rows: T[], key: keyof T) => rows.map((r) => r[key]).sort();

async function seed() {
  const ctx = await makeHouseholdFixture(db);
  const tok = (hash: string, expiresAt: Date) => ({ tokenHash: hash, householdId: ctx.householdId, userId: ctx.userId, action: "snooze7" as const, expiresAt });
  await db.insert(schema.emailActionToken).values([
    tok("tok-old", ago(8)), // süresi 8 gün önce doldu → silinir
    tok("tok-recent", ago(2)), // 2 gün önce doldu → tutulur (kullanıcıya "süresi doldu" denir)
    tok("tok-valid", new Date(NOW.getTime() + DAY)),
  ]);
  await db.insert(schema.verification).values([
    { id: "v-old", identifier: "sign-in-otp-x", value: "h", expiresAt: ago(0.01) },
    { id: "v-new", identifier: "sign-in-otp-y", value: "h", expiresAt: new Date(NOW.getTime() + 600_000) },
  ]);
  await db.insert(schema.session).values([
    { id: "s-old", token: "s-old", userId: ctx.userId, expiresAt: ago(1) },
    { id: "s-new", token: "s-new", userId: ctx.userId, expiresAt: new Date(NOW.getTime() + 30 * DAY) },
  ]);
  await db.insert(schema.emailLog).values([
    { to: "a@example.com", subject: "eski", kind: "alert", status: "sent", createdAt: ago(181) },
    { to: "a@example.com", subject: "yeni", kind: "alert", status: "sent", createdAt: ago(179) },
  ]);
  const alertRow = (over: Partial<typeof schema.alert.$inferInsert>) => ({
    householdId: ctx.householdId,
    rule: "EXPIRY_SOON",
    subjectType: "lot",
    subjectId: crypto.randomUUID(),
    severity: "medium" as const,
    lastSeenAt: ago(200),
    ...over,
  });
  const alerts = await db
    .insert(schema.alert)
    .values([
      alertRow({ title: "resolved-old", state: "resolved", resolvedAt: ago(181) }),
      alertRow({ title: "resolved-new", state: "resolved", resolvedAt: ago(10) }),
      alertRow({ title: "ack-old", state: "acknowledged", lastSeenAt: ago(181) }),
      alertRow({ title: "ack-still-seen", state: "acknowledged", lastSeenAt: ago(1) }),
      alertRow({ title: "open-old", state: "open", lastSeenAt: ago(400) }),
    ])
    .returning();
  const byTitle = new Map(alerts.map((a) => [a.title, a.id]));
  await db.insert(schema.alertDelivery).values([
    { alertId: byTitle.get("resolved-old")!, userId: ctx.userId, channel: "instant", sentAt: ago(200) },
    { alertId: byTitle.get("resolved-new")!, userId: ctx.userId, channel: "instant", sentAt: ago(20) },
  ]);
  await db.insert(schema.barcodeCache).values([
    { ean: "0000000000001", found: false, fetchedAt: ago(31) },
    { ean: "0000000000002", found: false, fetchedAt: ago(5) },
    { ean: "0000000000003", found: true, payload: {}, fetchedAt: ago(400) },
  ]);
  await db.insert(schema.dispatchClaim).values([
    { householdId: ctx.householdId, slot: "old", claimedAt: ago(31) },
    { householdId: ctx.householdId, slot: "new", claimedAt: ago(1) },
  ]);
  await db.insert(schema.rateLimit).values([
    { id: "rl-old", key: "1.2.3.4/email-otp/send-verification-otp", count: 3, lastRequest: ago(3).getTime() },
    { id: "rl-new", key: "5.6.7.8/email-otp/send-verification-otp", count: 1, lastRequest: ago(0.01).getTime() },
  ]);
  await db.insert(schema.appRateLimit).values([
    { key: "barcode:day:old", windowStart: ago(3), count: 10 },
    { key: "barcode:day:new", windowStart: ago(0.5), count: 2 },
  ]);
  const day = (d: number) => ago(d).toISOString().slice(0, 10);
  await db.insert(schema.weatherCache).values([
    { lat: 39.9, lon: 32.9, fetchedOn: day(15), days: [] },
    { lat: 39.9, lon: 32.9, fetchedOn: day(13), days: [] },
  ]);
  const sub = (endpoint: string, over: Partial<typeof schema.pushSubscription.$inferInsert>) => ({
    userId: ctx.userId,
    endpoint: `https://fcm.googleapis.com/fcm/send/${endpoint}`,
    p256dh: "p",
    auth: "a",
    createdAt: ago(60),
    ...over,
  });
  await db.insert(schema.pushSubscription).values([
    sub("stale", { failureCount: 12, lastSuccessAt: ago(40) }),
    sub("recently-ok", { failureCount: 12, lastSuccessAt: ago(5) }),
    sub("few-failures", { failureCount: 3, lastSuccessAt: ago(50) }),
  ]);
  // Kayıt davet kodları: kullanılamaz hâle geldikten 30 gün sonra silinir
  await db.insert(schema.signupCode).values([
    { codeHash: "kod-eski-kullanildi", hint: "AAAA", expiresAt: ago(-20), usedAt: ago(31), usedBy: ctx.userId },
    { codeHash: "kod-eski-doldu", hint: "BBBB", expiresAt: ago(31), claimedEmail: "kim@example.com" },
    { codeHash: "kod-yeni-doldu", hint: "CCCC", expiresAt: ago(5) },
    { codeHash: "kod-gecerli", hint: "DDDD", expiresAt: ago(-10) },
  ]);
  await db.insert(schema.aiUsage).values([
    { householdId: ctx.householdId, kind: "label", model: "m", ok: true, createdAt: ago(91) },
    { householdId: ctx.householdId, kind: "label", model: "m", ok: true, createdAt: ago(89) },
  ]);
  return ctx;
}

describe("purgeExpired", () => {
  it("yalnızca saklama süresini aşanları siler; ikinci çalıştırma hiçbir şey silmez", async () => {
    const ctx = await seed();
    const r = await purgeExpired(db, NOW);
    expect(r.complete).toBe(true);
    expect(r.deleted).toEqual({
      emailActionTokens: 1,
      verifications: 1,
      sessions: 1,
      emailLogs: 1,
      alerts: 2,
      negativeBarcodes: 1,
      dispatchClaims: 1,
      rateLimits: 1,
      appRateLimits: 1,
      weatherCache: 1,
      stalePushSubscriptions: 1,
      signupCodes: 2,
      aiUsage: 1,
    });

    expect(ids(await db.select().from(schema.emailActionToken), "tokenHash")).toEqual(["tok-recent", "tok-valid"]);
    expect(ids(await db.select().from(schema.verification), "id")).toEqual(["v-new"]);
    expect(ids(await db.select().from(schema.session), "id")).toEqual(["s-new"]);
    expect(ids(await db.select().from(schema.emailLog), "subject")).toEqual(["yeni"]);
    const alerts = await db.select().from(schema.alert).where(eq(schema.alert.householdId, ctx.householdId));
    expect(ids(alerts, "title")).toEqual(["ack-still-seen", "open-old", "resolved-new"]);
    // Gönderim kayıtları uyarıyla birlikte silinir.
    const deliveries = await db.select().from(schema.alertDelivery).where(eq(schema.alertDelivery.userId, ctx.userId));
    expect(deliveries).toHaveLength(1);
    expect(ids(await db.select().from(schema.barcodeCache), "ean")).toEqual(["0000000000002", "0000000000003"]);
    expect(ids(await db.select().from(schema.dispatchClaim), "slot")).toEqual(["new"]);
    expect(ids(await db.select().from(schema.rateLimit), "id")).toEqual(["rl-new"]);
    expect(ids(await db.select().from(schema.appRateLimit), "key")).toEqual(["barcode:day:new"]);
    expect(await db.select().from(schema.weatherCache)).toHaveLength(1);
    expect((await db.select().from(schema.pushSubscription)).map((x) => x.endpoint.split("/").pop()).sort()).toEqual(["few-failures", "recently-ok"]);
    expect(ids(await db.select().from(schema.signupCode), "codeHash")).toEqual(["kod-gecerli", "kod-yeni-doldu"]);
    expect(await db.select().from(schema.aiUsage)).toHaveLength(1);

    const again = await purgeExpired(db, NOW);
    expect(Object.values(again.deleted).every((n) => n === 0)).toBe(true);
  });

  it("küçük partiler: parti sınırına gelince durur, sonraki çalıştırma kaldığı yerden devam eder", async () => {
    await db.insert(schema.emailLog).values(
      Array.from({ length: 7 }, (_, i) => ({ to: "b@example.com", subject: `p${i}`, kind: "alert", status: "sent" as const, createdAt: ago(200) })),
    );
    const first = await purgeExpired(db, NOW, { batchSize: 2, maxBatchesPerTable: 2 });
    expect(first.deleted.emailLogs).toBe(4);
    expect(first.complete).toBe(false);
    const second = await purgeExpired(db, NOW, { batchSize: 2, maxBatchesPerTable: 2 });
    expect(second.deleted.emailLogs).toBe(3);
    expect(second.complete).toBe(true);
  });

  it("geçmiş bir son süre verilirse hiçbir parti başlamaz", async () => {
    const r = await purgeExpired(db, NOW, { deadline: 0 });
    expect(r.complete).toBe(false);
    expect(Object.values(r.deleted).every((n) => n === 0)).toBe(true);
  });

  it("hedef listesi genişletilebilir (her hedefin adı benzersiz)", () => {
    const names = purgeTargets(NOW).map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
  });
});
