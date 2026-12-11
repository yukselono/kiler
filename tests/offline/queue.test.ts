/**
 * Kuyruk + senkron motoru (AC-TOUR-02, birim düzeyi): çevrimdışıyken yapılan değişiklikler önce cihaza
 * yazılır ve kuyruğa alınır; bağlantı gelince sırayla gönderilir ve sunucuda görünür.
 */
import "fake-indexeddb/auto";
import type { PGlite } from "@electric-sql/pglite";
import { asc, eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/client";
import { auditLog, listItem, lot } from "@/lib/db/schema";
import { type KilerOfflineDb, prepareOfflineStore } from "@/lib/offline/db";
import { pendingFor, type QueueContext, queueLotCreate, queueLotSplit, queueLotUpdate, queueProductCreate } from "@/lib/offline/queue";
import { configureSync, onSyncEvent, resetSyncForTests, type SyncEvent, syncNow } from "@/lib/offline/sync";
import { createLot, updateLot } from "@/lib/services/lots";
import type { SyncActor } from "@/lib/sync/server";
import { createTestDb, type Seed, seedHousehold } from "../sync/db";
import { type FakeServer, fakeSyncServer, newOfflineDb } from "./helpers";

let db: Db;
let client: PGlite;
let s: Seed;
let offline: KilerOfflineDb;
let server: FakeServer;
let online = true;
let role: SyncActor["role"] = "editor";
let events: SyncEvent[] = [];
let stopEvents: () => void;

const TODAY = "2026-12-09";

beforeAll(async () => {
  ({ db, client } = await createTestDb());
  s = await seedHousehold(db);
});
afterAll(async () => {
  await client.close();
});

beforeEach(async () => {
  resetSyncForTests();
  online = true;
  role = "editor";
  offline = newOfflineDb();
  server = fakeSyncServer(db, () => ({ userId: role === "viewer" ? s.viewer.id : s.editor.id, householdId: s.household.id, role }));
  configureSync({ db: () => offline, fetch: server.fetch, online: () => online, today: () => TODAY });
  events = [];
  stopEvents = onSyncEvent((e) => events.push(e));
  await prepareOfflineStore(offline, s.household.id, s.editor.id);
});
afterEach(async () => {
  stopEvents();
  offline.close();
});

const ctx = (): QueueContext => ({ db: offline, householdId: s.household.id, userId: s.editor.id, today: TODAY });

async function serverLot(id: string) {
  const [row] = await db.select().from(lot).where(eq(lot.id, id));
  return row;
}

async function makeLots(n: number) {
  const out = [];
  for (let i = 0; i < n; i++) {
    out.push(
      await createLot(db, s.household.id, s.owner.id, {
        catalogItemId: s.items.su.id,
        locationId: s.locations.kiler.id,
        quantity: 10 + i,
        unit: "L",
        dateType: "TETT",
      }),
    );
  }
  return out;
}

describe("AC-TOUR-02: çevrimdışı 5 güncelleme", () => {
  it("kuyruğa alınır, cihazda hemen görünür; bağlantı gelince sırayla gönderilir ve sunucuda görünür", async () => {
    const [a, b, c, d, e] = await makeLots(5);
    expect(await syncNow()).toMatchObject({ ok: true, full: true });
    expect(await offline.lots.count()).toBeGreaterThanOrEqual(5);

    online = false;
    const local = async (id: string) => (await offline.lots.get(id))!;
    await queueLotUpdate(ctx(), await local(a.id), { expiresOn: "2027-08-31", datePrecision: "month", dateType: "TETT" });
    await queueLotUpdate(ctx(), await local(b.id), { quantity: 4 });
    await queueLotUpdate(ctx(), await local(c.id), { locationId: s.locations.balkon.id, needsCheck: false }, "move");
    await queueLotUpdate(ctx(), await local(d.id), { status: "consumed" }, "consume");
    await queueLotUpdate(ctx(), await local(e.id), { locationId: null, needsCheck: true }, "move");

    const queued = await pendingFor(offline, s.household.id);
    expect(queued).toHaveLength(5);
    expect(queued.map((q) => q.lotId)).toEqual([a.id, b.id, c.id, d.id, e.id]);
    // İyimser yerel değerler
    expect(await local(a.id)).toMatchObject({ expiresOn: "2027-08-31", datePrecision: "month" });
    expect((await local(b.id)).quantity).toBe(4);
    expect((await local(d.id)).status).toBe("consumed");
    // Çevrimdışı: istek gitmez, sunucu değişmez
    const callsBefore = server.calls.length;
    expect(await syncNow()).toEqual({ ok: false, reason: "offline" });
    expect(server.calls.length).toBe(callsBefore);
    expect((await serverLot(b.id)).quantity).toBe(11);

    online = true;
    const res = await syncNow();
    expect(res).toMatchObject({ ok: true, applied: 5 });
    const sent = server.calls.at(-1)!;
    expect(sent.since).not.toBeNull();
    expect(sent.mutations.map((m) => m.lotId)).toEqual([a.id, b.id, c.id, d.id, e.id]);
    expect(await offline.queue.count()).toBe(0);

    expect(await serverLot(a.id)).toMatchObject({ expiresOn: "2027-08-31", datePrecision: "month", version: 2 });
    expect((await serverLot(b.id)).quantity).toBe(4);
    expect((await serverLot(c.id)).locationId).toBe(s.locations.balkon.id);
    expect((await serverLot(d.id)).status).toBe("consumed");
    expect(await serverLot(e.id)).toMatchObject({ locationId: null, needsCheck: true });
    const audit = await db.select({ entityId: auditLog.entityId, action: auditLog.action }).from(auditLog).where(eq(auditLog.householdId, s.household.id)).orderBy(asc(auditLog.id));
    const tail = audit.slice(-5);
    expect(tail.map((r) => r.entityId)).toEqual([a.id, b.id, c.id, d.id, e.id]);
    expect(tail.map((r) => r.action)).toEqual(["sync", "sync", "move", "consume", "move"]);
    // Yerel kopya sunucu sürümüne geçti
    expect((await local(a.id)).version).toBe(2);
    expect(events.some((ev) => ev.type === "synced")).toBe(true);
  });
});

describe("kuyruk", () => {
  it("art arda −/+ dokunuşları tek kayıtta birleşir (mutlak değer, ilk kimlik)", async () => {
    const [a] = await makeLots(1);
    await syncNow();
    online = false;
    for (const q of [9, 8, 7]) await queueLotUpdate(ctx(), (await offline.lots.get(a.id))!, { quantity: q });
    const queued = await pendingFor(offline, s.household.id);
    expect(queued).toHaveLength(1);
    expect(queued[0].mutation).toMatchObject({ patch: { quantity: 7 }, baseVersion: 1 });
    online = true;
    await syncNow();
    expect((await serverLot(a.id)).quantity).toBe(7);
  });

  it("istek sürerken yapılan değişiklik kaybolmaz: çekilen veri üzerine yeniden uygulanır ve sonra gönderilir", async () => {
    const [a] = await makeLots(1);
    await syncNow();
    await queueLotUpdate(ctx(), (await offline.lots.get(a.id))!, { quantity: 3 });
    server.beforeHandle = async () => {
      // Kullanıcı bu sırada tarih girdi (henüz gönderilmedi)
      await queueLotUpdate(ctx(), (await offline.lots.get(a.id))!, { expiresOn: "2028-01-31", datePrecision: "month" });
    };
    const first = syncNow();
    const res = await first;
    expect(res.ok).toBe(true);
    // Yeniden çalıştırma döngüsü ikinciyi de gönderdi
    await syncNow();
    expect(await offline.queue.count()).toBe(0);
    expect(await serverLot(a.id)).toMatchObject({ quantity: 3, expiresOn: "2028-01-31" });
    expect(await offline.lots.get(a.id)).toMatchObject({ quantity: 3, expiresOn: "2028-01-31", version: 3 });
  });

  it("çevrimdışı eklenen ürün + lot: ürün önce gider, lot ürüne bağlanır; bölme yeni lot üretir", async () => {
    const [a] = await makeLots(1);
    await syncNow();
    online = false;
    const productId = await queueProductCreate(ctx(), {
      catalogItemId: s.items.su.id,
      brand: "Erikli",
      name: "Doğal kaynak suyu",
      barcode: "8690000000019",
      packSize: 5,
      packUnit: "L",
      imageUrl: null,
      source: "manual",
    });
    const lotId = await queueLotCreate(ctx(), {
      catalogItemId: s.items.su.id,
      productId,
      locationId: s.locations.kiler.id,
      quantity: 10,
      unit: "L",
      dateType: "TETT",
      expiresOn: "2027-06-30",
      datePrecision: "month",
    });
    const splitId = await queueLotSplit(ctx(), (await offline.lots.get(a.id))!, 5, { dateType: "TETT", expiresOn: "2027-02-28", datePrecision: "month" });
    // Cihazda hemen: ürün barkodla bulunur, lotlar listede
    expect(await offline.products.where("barcode").equals("8690000000019").count()).toBe(1);
    expect(await offline.lots.get(lotId)).toMatchObject({ productId, quantity: 10 });
    expect((await offline.lots.get(a.id))!.quantity).toBe(5);
    expect(await offline.lots.get(splitId)).toMatchObject({ quantity: 5, expiresOn: "2027-02-28" });

    online = true;
    const res = await syncNow();
    expect(res).toMatchObject({ ok: true, applied: 4 });
    expect(await serverLot(lotId)).toMatchObject({ productId, quantity: 10 });
    expect(await serverLot(splitId)).toMatchObject({ quantity: 5, expiresOn: "2027-02-28", locationId: s.locations.kiler.id });
    expect((await serverLot(a.id)).quantity).toBe(5);
    expect(await offline.products.get(productId)).toMatchObject({ householdId: s.household.id, name: "Doğal kaynak suyu" });
  });

  it("çevrimdışı eklenen ürün, gönderilince listede işaretlenir ve bildirilir", async () => {
    await syncNow();
    await db.insert(listItem).values({ householdId: s.household.id, catalogItemId: s.items.pil.id, title: "Pil AA", quantity: 4, unit: "adet" });
    online = false;
    await queueLotCreate(ctx(), { catalogItemId: s.items.pil.id, quantity: 4, unit: "adet", dateType: "none" }, { settleList: true });
    online = true;
    await syncNow();
    expect(events.filter((e) => e.type === "settled")).toMatchObject([{ items: [{ title: "Pil AA", done: true }] }]);
  });

  it("çakışma bildirilir; reddedilen oluşturma yerel kopyayı siler", async () => {
    const [a] = await makeLots(1);
    await syncNow();
    online = false;
    await queueLotUpdate(ctx(), (await offline.lots.get(a.id))!, { quantity: 1 });
    // Bu sırada başka biri sunucuda miktarı değiştirdi
    await updateLot(db, s.household.id, s.owner.id, a.id, { quantity: 20 });
    // Var olmayan kaleme lot (sunucu reddeder)
    const ghost = await queueLotCreate(ctx(), { catalogItemId: "00000000-0000-4000-8000-000000000000", quantity: 1, unit: "adet", dateType: "none" });
    expect(await offline.lots.get(ghost)).toBeTruthy();
    online = true;
    await syncNow();
    const conflict = events.find((ev) => ev.type === "conflicts");
    expect(conflict && conflict.type === "conflicts" && conflict.items[0]).toMatchObject({ lotId: a.id, fields: ["quantity"] });
    const rejected = events.find((ev) => ev.type === "rejected");
    expect(rejected && rejected.type === "rejected" && rejected.items[0].lotId).toBe(ghost);
    expect(await offline.lots.get(ghost)).toBeUndefined();
    expect((await serverLot(a.id)).quantity).toBe(1); // son yazan kazanır
    expect(await offline.queue.count()).toBe(0);
  });

  it("izleyicinin kuyruğu reddedilir ve boşaltılır (403 read_only), veriler yine çekilir", async () => {
    const [a] = await makeLots(1);
    await syncNow();
    role = "viewer";
    await queueLotUpdate(ctx(), (await offline.lots.get(a.id))!, { quantity: 2 });
    const res = await syncNow();
    expect(res.ok).toBe(true);
    expect(await offline.queue.count()).toBe(0);
    expect(events.some((ev) => ev.type === "rejected")).toBe(true);
    expect((await serverLot(a.id)).quantity).toBe(10);
    expect((await offline.lots.get(a.id))!.quantity).toBe(10); // tam çekmeyle geri alındı
  });

  it("hane değişince görüntü temizlenir; aynı kullanıcının bekleyen kayıtları korunur, başka kullanıcıda silinir", async () => {
    const [a] = await makeLots(1);
    await syncNow();
    online = false;
    await queueLotUpdate(ctx(), (await offline.lots.get(a.id))!, { quantity: 2 });
    const other = "11111111-1111-4111-8111-111111111111";
    expect(await prepareOfflineStore(offline, other, s.editor.id)).toEqual({ reset: true });
    expect(await offline.lots.count()).toBe(0);
    expect(await offline.queue.count()).toBe(1);
    expect(await prepareOfflineStore(offline, other, s.editor.id)).toEqual({ reset: false });
    expect(await prepareOfflineStore(offline, other, "u_baska")).toEqual({ reset: true });
    expect(await offline.queue.count()).toBe(0);
  });

  it("geçersiz mutasyon kuyruğa giremez", async () => {
    await expect(queueLotUpdate(ctx(), { id: "x", version: 1 }, { quantity: 1 })).rejects.toThrow();
    await expect(queueLotUpdate(ctx(), { id: "11111111-1111-4111-8111-111111111111", version: 1 }, { quantity: -1 })).rejects.toThrow();
    expect(await offline.queue.count()).toBe(0);
  });
});
