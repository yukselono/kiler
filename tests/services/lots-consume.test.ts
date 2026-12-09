/**
 * Lot tüketme / atma / bağışlama (consumeLot) ve geri alma: kısmi tüketim miktarı düşürür, tamamı durum değiştirir,
 * etkin olmayan lot stoktan düşer ve açık uyarıları kapanır; durum geri alınınca stoğa döner.
 */
import type { PGlite } from "@electric-sql/pglite";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";
import { consumeLot, createLot, getLot, updateLot } from "@/lib/services/lots";
import { loadHouseholdModel } from "@/lib/services/model";
import { loadStockLots } from "@/lib/services/targets";
import { createImportTestDb, makeHouseholdFixture } from "../import/db";
import { catalogId } from "./helpers";

let db: Db;
let client: PGlite;
let ctx: Awaited<ReturnType<typeof makeHouseholdFixture>>;
let other: Awaited<ReturnType<typeof makeHouseholdFixture>>;
let water: string;

beforeAll(async () => {
  ({ db, client } = await createImportTestDb());
  ctx = await makeHouseholdFixture(db);
  other = await makeHouseholdFixture(db);
  water = await catalogId(db, "icme-suyu");
}, 60_000);

afterAll(async () => {
  await client?.close();
});

const newWaterLot = (quantity = 10) =>
  createLot(db, ctx.householdId, ctx.userId, {
    catalogItemId: water,
    quantity,
    unit: "L",
    dateType: "TETT",
    expiresOn: "2027-01-31",
    datePrecision: "month",
    locationId: ctx.locationId,
  });

async function auditActions(lotId: string) {
  const rows = await db
    .select({ action: schema.auditLog.action, change: schema.auditLog.change, version: schema.auditLog.version })
    .from(schema.auditLog)
    .where(and(eq(schema.auditLog.entity, "lot"), eq(schema.auditLog.entityId, lotId)));
  return rows;
}

async function stockIds() {
  const model = await loadHouseholdModel(db, ctx.householdId);
  return (await loadStockLots(db, model)).map((l) => l.id);
}

async function openAlert(lotId: string, rule = "EXPIRY_SOON") {
  const [a] = await db
    .insert(schema.alert)
    .values({ householdId: ctx.householdId, rule, subjectType: "lot", subjectId: lotId, severity: "medium", title: "Yakında doluyor" })
    .returning();
  return a;
}

async function alertState(id: string) {
  const [a] = await db.select({ state: schema.alert.state, resolvedAt: schema.alert.resolvedAt }).from(schema.alert).where(eq(schema.alert.id, id));
  return a;
}

describe("consumeLot", () => {
  it("kısmi tüketim miktarı düşürür, lot etkin kalır, sürüm artar ve denetim kaydı 'consume' olur", async () => {
    const l = await newWaterLot(10);
    const { lot: after } = await consumeLot(db, ctx.householdId, ctx.userId, l.id, { amount: 2.5 });
    expect(after).toMatchObject({ quantity: 7.5, status: "active", version: l.version + 1, updatedBy: ctx.userId });
    expect(await auditActions(l.id)).toContainEqual(
      expect.objectContaining({ action: "consume", change: { quantity: { from: 10, to: 7.5 } }, version: l.version + 1 }),
    );
    // Kayan nokta artığı kalmaz
    const { lot: again } = await consumeLot(db, ctx.householdId, ctx.userId, l.id, { amount: 0.1 });
    expect(again.quantity).toBe(7.4);
    expect(await stockIds()).toContain(l.id);
  });

  it("miktar verilmezse ya da kalandan fazlaysa tamamı tüketilir (miktar korunur, durum 'consumed')", async () => {
    const a = await newWaterLot(4);
    const { lot: all } = await consumeLot(db, ctx.householdId, ctx.userId, a.id);
    expect(all).toMatchObject({ status: "consumed", quantity: 4 });

    const b = await newWaterLot(4);
    const { lot: over } = await consumeLot(db, ctx.householdId, ctx.userId, b.id, { amount: 6 });
    expect(over).toMatchObject({ status: "consumed", quantity: 4 });

    const c = await newWaterLot(4);
    const { lot: exact } = await consumeLot(db, ctx.householdId, ctx.userId, c.id, { amount: 4 });
    expect(exact.status).toBe("consumed");

    const ids = await stockIds();
    for (const l of [a, b, c]) expect(ids).not.toContain(l.id);
  });

  it("atıldı: stoktan düşer, lotun açık uyarıları kapanır; başka lotun uyarısı açık kalır", async () => {
    const l = await newWaterLot(6);
    const keep = await newWaterLot(6);
    const mine = await openAlert(l.id);
    const mine2 = await openAlert(l.id, "EXPIRED_TETT");
    const theirs = await openAlert(keep.id);

    const { lot: after } = await consumeLot(db, ctx.householdId, ctx.userId, l.id, { status: "discarded" });
    expect(after.status).toBe("discarded");
    expect(await stockIds()).not.toContain(l.id);

    expect((await alertState(mine.id)).state).toBe("resolved");
    expect((await alertState(mine.id)).resolvedAt).toBeInstanceOf(Date);
    expect((await alertState(mine2.id)).state).toBe("resolved");
    expect((await alertState(theirs.id)).state).toBe("open");
  });

  it("bağışlandı da stoktan düşer; kısmi miktarla bağış yalnızca miktarı düşürür", async () => {
    const l = await newWaterLot(8);
    const { lot: partial } = await consumeLot(db, ctx.householdId, ctx.userId, l.id, { amount: 3, status: "donated" });
    expect(partial).toMatchObject({ quantity: 5, status: "active" });
    const { lot: all } = await consumeLot(db, ctx.householdId, ctx.userId, l.id, { status: "donated" });
    expect(all.status).toBe("donated");
    expect(await stockIds()).not.toContain(l.id);
  });

  it("geri alma: atılan lot önceki durumuna döndürülünce stoğa geri girer", async () => {
    const l = await newWaterLot(5);
    await consumeLot(db, ctx.householdId, ctx.userId, l.id, { status: "discarded" });
    const { lot: restored, conflicts } = await updateLot(db, ctx.householdId, ctx.userId, l.id, { status: "active" }, { action: "restore" });
    expect(conflicts).toEqual([]);
    expect(restored).toMatchObject({ status: "active", quantity: 5 });
    expect(await stockIds()).toContain(l.id);
    expect((await auditActions(l.id)).map((a) => a.action)).toEqual(["create", "consume", "restore"]);

    // Kısmi tüketimin geri alınması: miktar eski değerine yazılır
    await consumeLot(db, ctx.householdId, ctx.userId, l.id, { amount: 2 });
    const { lot: back } = await updateLot(db, ctx.householdId, ctx.userId, l.id, { quantity: 5 }, { action: "restore" });
    expect(back.quantity).toBe(5);
  });

  it("başka hanenin lotu tüketilemez ve değişmez", async () => {
    const l = await newWaterLot(3);
    await expect(consumeLot(db, other.householdId, other.userId, l.id)).rejects.toThrow(/Lot bulunamadı/);
    await expect(consumeLot(db, ctx.householdId, ctx.userId, "00000000-0000-4000-8000-000000000000")).rejects.toThrow(/Lot bulunamadı/);
    expect(await getLot(db, ctx.householdId, l.id)).toMatchObject({ status: "active", quantity: 3, version: l.version });
  });
});
