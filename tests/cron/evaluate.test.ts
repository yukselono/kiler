/**
 * evaluateHousehold (veritabanı): süren uyarıların toplu güncellenmesi (içeriği değişen / değişmeyen),
 * hedeflerin yeniden hesaplanması ve skor anlık görüntüsü; genel katalog önbelleğiyle aynı sonuç.
 */
import type { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";
import { evaluateHousehold } from "@/lib/services/alerts";
import { loadGlobalCatalog } from "@/lib/services/model";
import { createImportTestDb } from "../import/db";
import { catalogId, DAY, makeAlertingHousehold, NOW } from "./helpers";

let db: Db;
let client: PGlite;

beforeAll(async () => {
  ({ db, client } = await createImportTestDb());
});
afterAll(async () => {
  await client.close();
});

async function alertsOf(householdId: string) {
  return db.select().from(schema.alert).where(eq(schema.alert.householdId, householdId));
}

describe("evaluateHousehold", () => {
  it("ertesi gün: içeriği değişen uyarılar güncellenir, tümünün last_seen_at'i ilerler, yeni kayıt açılmaz", async () => {
    const ctx = await makeAlertingHousehold(db);
    // Tarihi yaklaşan lot: başlığı ("… N gün içinde …") her gün değişir.
    await db.insert(schema.lot).values({
      householdId: ctx.householdId,
      catalogItemId: await catalogId(db, "pil-aa"),
      quantity: 2,
      unit: "adet",
      dateType: "SKT",
      expiresOn: "2026-12-14",
      createdBy: ctx.userId,
      updatedBy: ctx.userId,
    });
    const first = await evaluateHousehold(db, ctx.householdId, { now: NOW });
    expect(first.created).toBeGreaterThan(0);
    const before = await alertsOf(ctx.householdId);
    const soonBefore = before.find((a) => a.rule === "EXPIRY_SOON")!;
    expect(soonBefore).toBeDefined();

    const tomorrow = new Date(NOW.getTime() + DAY);
    const second = await evaluateHousehold(db, ctx.householdId, { now: tomorrow });
    expect(second.created).toBe(0);
    expect(second.touched).toBe(before.filter((a) => a.state !== "resolved").length);

    const after = await alertsOf(ctx.householdId);
    expect(after).toHaveLength(before.length);
    for (const a of after.filter((x) => x.state !== "resolved")) expect(a.lastSeenAt.getTime()).toBe(tomorrow.getTime());
    const soonAfter = after.find((a) => a.id === soonBefore.id)!;
    expect(soonAfter.title).not.toBe(soonBefore.title);
    expect(soonAfter.payload.message).not.toEqual(soonBefore.payload.message);
    // Durum ve ilk görülme değişmez (yeniden gönderilmez).
    expect(soonAfter.state).toBe(soonBefore.state);
    expect(soonAfter.firstSeenAt.getTime()).toBe(soonBefore.firstSeenAt.getTime());

    const [hh] = await db.select().from(schema.household).where(eq(schema.household.id, ctx.householdId));
    expect(hh.lastEvaluatedOn).toBe("2026-12-10");
    const snaps = await db.select().from(schema.scoreSnapshot).where(eq(schema.scoreSnapshot.householdId, ctx.householdId));
    expect(snaps.map((s) => s.on).sort()).toEqual(["2026-12-09", "2026-12-09", "2026-12-10", "2026-12-10"]);
  });

  it("genel katalog önbelleğiyle aynı adaylar ve hedefler üretilir", async () => {
    const a = await makeAlertingHousehold(db);
    const b = await makeAlertingHousehold(db);
    // Haneye özel bir kalem: önbellekli yolda da görünmeli.
    await db.insert(schema.catalogItem).values({ slug: "ozel-kalem", name: "Özel kalem", category: "Diğer", unit: "adet", householdId: b.householdId, sort: 5 });

    const plain = await evaluateHousehold(db, a.householdId, { now: NOW });
    const cached = await evaluateHousehold(db, b.householdId, { now: NOW, globalCatalog: await loadGlobalCatalog(db) });
    const keys = (r: typeof plain) => r.candidates.map((c) => `${c.rule}|${c.subjectType}|${c.threshold}`).sort();
    expect(keys(cached).filter((k) => !k.includes("|lot|"))).toEqual(keys(plain).filter((k) => !k.includes("|lot|")));
    expect(cached.stocks.map((s) => s.score.score)).toEqual(plain.stocks.map((s) => s.score.score));
    expect(cached.stocks.map((s) => s.lines.length)).toEqual(plain.stocks.map((s) => s.lines.length));
  });
});
