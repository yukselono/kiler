/**
 * Senkron günlüğü (lib/offline/sync-log.ts): reddedilen ve çakışan değişiklikler cihazda kalıcı olarak
 * kaydedilir, son 100 kayıt tutulur, çıkışta ve hesap değişince silinir.
 */
import "fake-indexeddb/auto";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/client";
import { clearOfflineStore, type KilerOfflineDb, prepareOfflineStore } from "@/lib/offline/db";
import { type QueueContext, queueLotCreate, queueLotUpdate } from "@/lib/offline/queue";
import { configureSync, onSyncEvent, resetSyncForTests, type SyncEvent, syncNow } from "@/lib/offline/sync";
import { describeChange, readSyncLog, recordSyncIssues, SYNC_LOG_LIMIT } from "@/lib/offline/sync-log";
import { createLot, updateLot } from "@/lib/services/lots";
import { capitalizeTr, conflictDetail } from "@/lib/sync/labels";
import type { SyncMutation } from "@/lib/sync/protocol";
import type { SyncActor } from "@/lib/sync/server";
import { createTestDb, type Seed, seedHousehold } from "../sync/db";
import { fakeSyncServer, newOfflineDb } from "./helpers";

const TODAY = "2026-12-09";
const AT = "2026-12-09T10:00:00.000Z";
const LOT = "22222222-2222-4222-8222-222222222222";
const ITEM = "33333333-3333-4333-8333-333333333333";

describe("describeChange", () => {
  const update = (patch: Record<string, unknown>, action?: "sync" | "move" | "consume") =>
    ({ id: LOT, at: AT, entity: "lot", op: "update", lotId: LOT, baseVersion: 1, patch, action }) as SyncMutation;

  it("mutasyon türüne ve alanlara göre kısa Türkçe ad", () => {
    expect(
      describeChange({
        id: LOT,
        at: AT,
        entity: "product",
        op: "create",
        productId: LOT,
        patch: { catalogItemId: null, brand: null, name: "Su", barcode: null, packSize: null, packUnit: null, imageUrl: null, source: "manual" },
      }),
    ).toBe("yeni ürün");
    expect(describeChange({ id: LOT, at: AT, entity: "lot", op: "create", lotId: LOT, patch: { catalogItemId: ITEM, quantity: 1, unit: "adet", dateType: "none" } })).toBe(
      "yeni kayıt",
    );
    expect(describeChange(update({ quantity: 0, status: "consumed" }, "consume"))).toBe("tüketim");
    expect(describeChange(update({ locationId: ITEM }, "move"))).toBe("konum değişikliği");
    expect(describeChange(update({}))).toBe("doğrulama");
    expect(describeChange(update({ quantity: 2, expiresOn: "2027-01-31", datePrecision: "month" }))).toBe("miktar ve tarih değişikliği");
    expect(describeChange(undefined, ["quantity"])).toBe("miktar değişikliği");
    expect(describeChange(undefined)).toBe("değişiklik");
  });

  it("çakışma açıklaması Türkçe büyük harfle başlar", () => {
    expect(capitalizeTr("işaret")).toBe("İşaret");
    expect(conflictDetail(["needsCheck"])).toBe("Kontrol işareti başka biri tarafından da değiştirilmişti; sizin girdiğiniz değer kaydedildi.");
  });
});

describe("günlük deposu", () => {
  let offline: KilerOfflineDb;
  const H1 = "11111111-1111-4111-8111-111111111111";
  const H2 = "44444444-4444-4444-8444-444444444444";

  beforeEach(async () => {
    offline = newOfflineDb();
    await prepareOfflineStore(offline, H1, "u_1");
  });
  afterEach(() => offline.close());

  it(`en çok ${SYNC_LOG_LIMIT} kayıt tutulur; en eskiler düşer, en yeni başta okunur`, async () => {
    for (let batch = 0; batch < 3; batch++) {
      await recordSyncIssues(
        offline,
        H1,
        Array.from({ length: 35 }, (_, i) => ({ kind: "rejected" as const, mutationId: null, lotId: null, error: `Hata ${batch * 35 + i}.` })),
      );
    }
    const log = await readSyncLog(offline);
    expect(log).toHaveLength(SYNC_LOG_LIMIT);
    expect(log[0].message).toBe("Hata 104.");
    expect(log.at(-1)!.message).toBe("Hata 5.");
    expect(log[0]).toMatchObject({ kind: "rejected", householdId: H1, title: "Bir kayıt", change: "değişiklik" });
  });

  it("hane değişince kalır; başka hesap açılınca ve depo temizlenince silinir", async () => {
    await recordSyncIssues(offline, H1, [{ kind: "conflict", mutationId: null, lotId: LOT, fields: ["quantity"] }]);
    expect(await prepareOfflineStore(offline, H2, "u_1")).toEqual({ reset: true });
    expect(await offline.syncLog.count()).toBe(1);
    await prepareOfflineStore(offline, H2, "u_2");
    expect(await offline.syncLog.count()).toBe(0);

    await recordSyncIssues(offline, H2, [{ kind: "rejected", mutationId: null, lotId: null, error: "Olmadı." }]);
    await clearOfflineStore(offline);
    expect(await offline.syncLog.count()).toBe(0);
  });
});

describe("senkron motoru günlüğe yazar", () => {
  let db: Db;
  let client: PGlite;
  let s: Seed;
  let offline: KilerOfflineDb;
  let online = true;
  let role: SyncActor["role"] = "editor";
  let events: SyncEvent[] = [];
  let stopEvents: () => void;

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
    const server = fakeSyncServer(db, () => ({ userId: role === "viewer" ? s.viewer.id : s.editor.id, householdId: s.household.id, role }));
    configureSync({ db: () => offline, fetch: server.fetch, online: () => online, today: () => TODAY });
    events = [];
    stopEvents = onSyncEvent((e) => events.push(e));
    await prepareOfflineStore(offline, s.household.id, s.editor.id);
  });
  afterEach(() => {
    stopEvents();
    offline.close();
  });

  const ctx = (): QueueContext => ({ db: offline, householdId: s.household.id, userId: s.editor.id, today: TODAY });
  const newLot = () =>
    createLot(db, s.household.id, s.owner.id, { catalogItemId: s.items.su.id, locationId: s.locations.kiler.id, quantity: 10, unit: "L", dateType: "TETT" });

  it("çakışma ve reddedilen oluşturma kaydedilir; yerel kopyası silinen lotun adı mutasyondan bulunur", async () => {
    const a = await newLot();
    await syncNow();
    online = false;
    await queueLotUpdate(ctx(), (await offline.lots.get(a.id))!, { quantity: 1 });
    await updateLot(db, s.household.id, s.owner.id, a.id, { quantity: 20 });
    // Var olmayan konuma lot: sunucu reddeder, iyimser yerel kopya silinir
    const ghost = await queueLotCreate(ctx(), {
      catalogItemId: s.items.su.id,
      locationId: "00000000-0000-4000-8000-000000000000",
      quantity: 1,
      unit: "L",
      dateType: "none",
    });
    online = true;
    await syncNow();

    expect(events.map((e) => e.type)).toEqual(expect.arrayContaining(["conflicts", "rejected"]));
    expect(await offline.lots.get(ghost)).toBeUndefined();
    const log = await readSyncLog(offline);
    expect(log).toHaveLength(2);
    const conflict = log.find((e) => e.kind === "conflict");
    const rejected = log.find((e) => e.kind === "rejected");
    expect(conflict).toMatchObject({
      householdId: s.household.id,
      title: "İçme suyu",
      change: "miktar değişikliği",
      lotId: a.id,
      message: "Miktar başka biri tarafından da değiştirilmişti; sizin girdiğiniz değer kaydedildi.",
    });
    expect(rejected).toMatchObject({ householdId: s.household.id, title: "İçme suyu", change: "yeni kayıt", lotId: ghost });
    expect(rejected!.message.length).toBeGreaterThan(0);
    expect(Date.parse(rejected!.at)).not.toBeNaN();
  });

  it("izleyicinin reddedilen kuyruğu da kaydedilir", async () => {
    const a = await newLot();
    await syncNow();
    role = "viewer";
    await queueLotUpdate(ctx(), (await offline.lots.get(a.id))!, { quantity: 2 });
    await syncNow();
    const [entry] = await readSyncLog(offline);
    expect(entry).toMatchObject({ kind: "rejected", title: "İçme suyu", change: "miktar değişikliği", message: "İzleyici rolündesiniz; değişiklik kaydedilemedi." });
  });

  it("sorunsuz senkron günlüğe bir şey yazmaz", async () => {
    const a = await newLot();
    await syncNow();
    await queueLotUpdate(ctx(), (await offline.lots.get(a.id))!, { quantity: 3 });
    await syncNow();
    expect(await offline.syncLog.count()).toBe(0);
  });
});
