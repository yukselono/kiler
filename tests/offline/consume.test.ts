/**
 * Çevrimdışı tüketim (Tüket modu, kesinti modu "1 tüketildi"): FEFO, lotlar arası taşma, kuyruk ve geri alma;
 * kesinti oturumu; sürüm 2 tablolarının hane değişince temizlenmesi.
 */
import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { applyConsumption, consumeCandidates, consumePatch, fefoSort, planConsumption, undoConsumption, undoPatch } from "@/lib/offline/consume";
import { type OfflineLot, prepareOfflineStore } from "@/lib/offline/db";
import type { QueueContext } from "@/lib/offline/queue";
import { endOutage, getActiveOutage, resumeOutage, setOutageTypes, startOutage, toggleOutageItem } from "@/lib/outage/session";
import { newOfflineDb } from "./helpers";

const HH = "11111111-1111-4111-8111-111111111111";
const USER = "u_test";
let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;

function lot(extra: Partial<OfflineLot>): OfflineLot {
  return {
    id: uuid(),
    catalogItemId: "22222222-2222-4222-8222-222222222222",
    productId: null,
    locationId: null,
    quantity: 1,
    unit: "adet",
    dateType: "TETT",
    expiresOn: null,
    datePrecision: "day",
    status: "active",
    openedOn: null,
    useWithinDaysAfterOpen: null,
    acquiredOn: null,
    note: null,
    needsCheck: false,
    lastVerifiedAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    version: 3,
    ...extra,
  };
}

describe("fefoSort / consumeCandidates", () => {
  const P = "33333333-3333-4333-8333-333333333333";
  const late = lot({ productId: P, expiresOn: "2027-05-01" });
  const early = lot({ productId: P, expiresOn: "2027-01-01" });
  const openedSameDay = lot({ productId: P, expiresOn: "2027-01-01", status: "opened" });
  const undated = lot({ productId: P, expiresOn: null });
  const bag = lot({ productId: P, expiresOn: "2026-12-20", status: "in_bag" });
  const consumed = lot({ productId: P, expiresOn: "2026-12-15", status: "consumed" });
  const otherBrand = lot({ productId: null, expiresOn: "2026-12-30" });

  it("son tarih en yakın önce; eşitse açılmış önce; tarihsiz en sonda; çanta ve tüketilmiş hariç", () => {
    expect(fefoSort([late, undated, early, openedSameDay, bag, consumed]).map((l) => l.id)).toEqual([openedSameDay.id, early.id, late.id, undated.id]);
  });

  it("önce aynı ürün, yoksa aynı kalem", () => {
    const all = [late, early, otherBrand, bag];
    expect(consumeCandidates(all, { productId: P, catalogItemId: late.catalogItemId })).toMatchObject({ matchedBy: "product" });
    expect(consumeCandidates(all, { productId: P, catalogItemId: late.catalogItemId }).lots.map((l) => l.id)).toEqual([early.id, late.id]);
    const byItem = consumeCandidates(all, { productId: "44444444-4444-4444-8444-444444444444", catalogItemId: late.catalogItemId });
    expect(byItem.matchedBy).toBe("item");
    expect(byItem.lots[0].id).toBe(otherBrand.id);
    expect(consumeCandidates(all, { productId: null, catalogItemId: "yok" })).toEqual({ lots: [], matchedBy: null });
  });
});

describe("planConsumption", () => {
  it("bir paket: ilk lottan düşer", () => {
    const a = lot({ quantity: 3 });
    const plan = planConsumption([a], 1, () => 1);
    expect(plan).toEqual({ steps: [{ lotId: a.id, before: { quantity: 3, status: "active" }, take: 1, after: 2 }], shortPacks: 0 });
    expect(consumePatch(plan.steps[0])).toEqual({ quantity: 2 });
    expect(undoPatch(plan.steps[0])).toEqual({ quantity: 3 });
  });

  it("lot yetmezse sıradakine taşar; biten lot 'tüketildi' olur", () => {
    const a = lot({ quantity: 1, status: "opened" });
    const b = lot({ quantity: 4 });
    const plan = planConsumption([a, b], 3, () => 1);
    expect(plan.steps.map((s) => [s.lotId, s.take, s.after])).toEqual([
      [a.id, 1, 0],
      [b.id, 2, 2],
    ]);
    expect(consumePatch(plan.steps[0])).toEqual({ status: "consumed" });
    expect(undoPatch(plan.steps[0])).toEqual({ status: "opened", quantity: 1 });
  });

  it("ölçü birimli lot: paket = 5 L", () => {
    const water = lot({ quantity: 12, unit: "L" });
    const plan = planConsumption([water], 2, () => 5);
    expect(plan.steps[0]).toMatchObject({ take: 10, after: 2 });
  });

  it("stok yetmezse eksik paket bildirilir", () => {
    const a = lot({ quantity: 2 });
    expect(planConsumption([a], 5, () => 1)).toMatchObject({ shortPacks: 3 });
    expect(planConsumption([], 1, () => 1)).toEqual({ steps: [], shortPacks: 1 });
  });
});

describe("applyConsumption / undoConsumption (Dexie + kuyruk)", () => {
  it("iyimser yazar, kuyruğa 'consume' ekler, geri alma eski değerlere döner", async () => {
    const db = newOfflineDb();
    await prepareOfflineStore(db, HH, USER);
    const a = lot({ quantity: 1, status: "opened" });
    const b = lot({ quantity: 4 });
    await db.lots.bulkPut([a, b]);
    const ctx: QueueContext = { db, householdId: HH, userId: USER, today: "2026-12-09", now: () => new Date("2026-12-09T10:00:00Z") };

    const applied = await applyConsumption(ctx, planConsumption([a, b], 2, () => 1));
    expect(applied).toHaveLength(2);
    expect(await db.lots.get(a.id)).toMatchObject({ status: "consumed" });
    expect(await db.lots.get(b.id)).toMatchObject({ quantity: 3, status: "active" });
    const queued = await db.queue.toArray();
    expect(queued.map((q) => q.mutation)).toEqual([
      expect.objectContaining({ entity: "lot", op: "update", lotId: a.id, patch: { status: "consumed" }, action: "consume", baseVersion: 3 }),
      expect.objectContaining({ lotId: b.id, patch: { quantity: 3 }, action: "consume" }),
    ]);

    await undoConsumption(ctx, applied);
    expect(await db.lots.get(a.id)).toMatchObject({ status: "opened", quantity: 1 });
    expect(await db.lots.get(b.id)).toMatchObject({ quantity: 4 });
    db.close();
  });
});

describe("kesinti oturumu (yalnızca cihazda)", () => {
  it("başlat, türleri birleştir, işaretle, bitir", async () => {
    const db = newOfflineDb();
    await prepareOfflineStore(db, HH, USER);
    expect(await getActiveOutage(db, HH)).toBeNull();
    await expect(startOutage(db, HH, [])).rejects.toThrow("En az bir");

    const s = await startOutage(db, HH, ["elektrik"], new Date("2026-12-09T08:00:00Z"));
    expect(s).toMatchObject({ types: ["elektrik"], startedAt: "2026-12-09T08:00:00.000Z", endedAt: null, done: [] });
    await toggleOutageItem(db, HH, "elektrik-buzdolabi", true);
    await startOutage(db, HH, ["su", "elektrik"]);
    expect(await getActiveOutage(db, HH)).toMatchObject({ types: ["elektrik", "su"], done: ["elektrik-buzdolabi"], startedAt: "2026-12-09T08:00:00.000Z" });

    await setOutageTypes(db, HH, ["su"]);
    await toggleOutageItem(db, HH, "elektrik-buzdolabi", false);
    expect(await getActiveOutage(db, HH)).toMatchObject({ types: ["su"], done: [] });
    expect(await getActiveOutage(db, "baska-hane")).toBeNull();

    await endOutage(db, HH);
    expect(await getActiveOutage(db, HH)).toBeNull();
    db.close();
  });

  it("bitirilen oturum geri alınınca işaretler ve türlerle sürer", async () => {
    const db = newOfflineDb();
    await prepareOfflineStore(db, HH, USER);
    expect(await resumeOutage(db, HH)).toBeNull(); // oturum yok
    await startOutage(db, HH, ["elektrik", "su"], new Date("2026-12-09T08:00:00Z"));
    await toggleOutageItem(db, HH, "elektrik-buzdolabi", true);
    expect(await resumeOutage(db, HH)).toBeNull(); // zaten sürüyor

    await endOutage(db, HH);
    expect(await resumeOutage(db, "baska-hane")).toBeNull();
    const resumed = await resumeOutage(db, HH);
    expect(resumed).toMatchObject({ endedAt: null, types: ["elektrik", "su"], done: ["elektrik-buzdolabi"], startedAt: "2026-12-09T08:00:00.000Z" });
    expect(await getActiveOutage(db, HH)).toEqual(resumed);
    db.close();
  });

  it("hane değişince kesinti, kit ve aile kartı kopyası da silinir", async () => {
    const db = newOfflineDb();
    await prepareOfflineStore(db, HH, USER);
    await startOutage(db, HH, ["deprem"]);
    await db.familyCard.put({ householdId: HH, householdName: "Ev", card: {} as never, cachedAt: "2026-12-09T00:00:00Z" });
    await db.kit.put({ householdId: HH } as never);
    const { reset } = await prepareOfflineStore(db, "55555555-5555-4555-8555-555555555555", USER);
    expect(reset).toBe(true);
    expect(await db.outage.count()).toBe(0);
    expect(await db.familyCard.count()).toBe(0);
    expect(await db.kit.count()).toBe(0);
    db.close();
  });
});
