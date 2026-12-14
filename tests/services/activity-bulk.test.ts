/**
 * Son hareketler ve envanterde toplu işlem (SPEC §5.17): geçmiş kayıtlarının açıklanması ve gruplanması, süzgeçler,
 * toplu taşıma / tüketme ve geri alma.
 */
import { randomUUID } from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type ActivityEntry, type ActivityLog, describeActivity, GROUP_WINDOW_SEC, groupActivity } from "@/lib/activity/describe";
import type { Db } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";
import { listActivity } from "@/lib/services/activity";
import { BulkLotError, bulkUpdateLots, consumeLot, createLot, restoreLots } from "@/lib/services/lots";
import { createImportTestDb } from "../import/db";
import { makeUser } from "../settings/db";
import { catalogId, onboard } from "./helpers";

let db: Db;
let client: PGlite;

beforeAll(async () => {
  ({ db, client } = await createImportTestDb());
}, 60_000);
afterAll(async () => {
  await client?.close();
});

const ctx = { locationName: (id: string) => ({ k: "Kiler", b: "Balkon dolabı" })[id] ?? null };
const log = (over: Partial<ActivityLog>): ActivityLog => ({
  id: 1,
  at: new Date("2026-12-13T10:00:00Z"),
  userId: "u1",
  who: "Ayşe",
  entity: "lot",
  entityId: "lot-1",
  action: "update",
  change: {},
  title: "İçme suyu",
  unit: "L",
  ...over,
});

describe("describeActivity", () => {
  it("ekleme, taşıma, tüketim, durum ve alan değişiklikleri okunur cümleye çevrilir", () => {
    expect(describeActivity(log({ action: "create", change: { quantity: 10, unit: "L", locationId: "k" } }), ctx)).toMatchObject({
      kind: "ekleme",
      verb: "eklendi",
      detail: "10 L · Kiler",
      href: "/envanter/lot-1",
      groupKey: "create:k",
    });
    expect(describeActivity(log({ action: "move", change: { locationId: { from: "k", to: "b" } } }), ctx)).toMatchObject({
      kind: "tasima",
      detail: "Kiler → Balkon dolabı",
      groupKey: "move:b",
    });
    expect(describeActivity(log({ action: "consume", change: { quantity: { from: 10, to: 7.5 } } }), ctx)).toMatchObject({
      kind: "tuketim",
      verb: "2,5 L kullanıldı",
    });
    expect(describeActivity(log({ action: "consume", change: { status: { from: "active", to: "discarded" } } }), ctx)).toMatchObject({
      kind: "tuketim",
      verb: "atıldı",
      groupKey: "status:discarded",
    });
    expect(describeActivity(log({ change: { status: { from: "consumed", to: "active" } } }), ctx).verb).toBe("yeniden stoğa alındı");
    expect(describeActivity(log({ action: "sync", change: { note: { from: null, to: "Kapalı" } } }), ctx)).toMatchObject({
      kind: "guncelleme",
      verb: "tur modunda güncellendi",
    });
  });

  it("içe aktarma tek satır; silinmiş ürün ve kullanıcı adla gösterilmez", () => {
    expect(describeActivity(log({ entity: "import", action: "import", change: { lotsCreated: 12, itemsCreated: 2 } }), ctx)).toMatchObject({
      title: "Tablo",
      verb: "içe aktarıldı",
      detail: "12 lot · 2 yeni kalem",
      href: null,
    });
    expect(describeActivity(log({ title: null, who: null, action: "create" }), ctx)).toMatchObject({
      title: "Silinmiş ürün",
      who: "Silinmiş kullanıcı",
      href: null,
    });
  });

  it("aynı kişinin aynı işi iki dakika içinde tekrarlaması tek grupta toplanır", () => {
    const at = (sec: number) => new Date(Date.UTC(2026, 11, 13, 10, 0, 0) - sec * 1000);
    const e = (id: number, sec: number, over: Partial<ActivityEntry> = {}): ActivityEntry => ({
      id,
      at: at(sec),
      userId: "u1",
      who: "Ayşe",
      kind: "tasima",
      title: `Ürün ${id}`,
      verb: "taşındı",
      detail: "",
      href: null,
      groupKey: "move:b",
      ...over,
    });
    const groups = groupActivity([
      e(5, 0),
      e(4, 30),
      e(3, GROUP_WINDOW_SEC + 5),
      e(2, GROUP_WINDOW_SEC + 6, { userId: "u2", who: "Mehmet" }),
      e(1, GROUP_WINDOW_SEC + 7, { userId: "u2", who: "Mehmet", groupKey: null }),
    ]);
    expect(groups.map((g) => g.entries.map((x) => x.id))).toEqual([[5, 4], [3], [2], [1]]);
  });
});

describe("toplu işlem ve geçmiş", () => {
  it("seçilenleri taşır ve tüketir (zaten uygun olanları atlar), geri alınca önceki haline döner; geçmişte görünür", async () => {
    const u = await makeUser(db, { name: "Ayşe" });
    const id = await onboard(db, u.id);
    const locs = await db.select().from(schema.location).where(eq(schema.location.householdId, id));
    const kiler = locs.find((l) => l.name === "Kiler")!.id;
    const balkon = locs.find((l) => l.name === "Balkon dolabı")!.id;
    const water = await catalogId(db, "icme-suyu");
    const a = await createLot(db, id, u.id, { catalogItemId: water, quantity: 10, unit: "L", locationId: kiler });
    const b = await createLot(db, id, u.id, { catalogItemId: water, quantity: 5, unit: "L", locationId: kiler });
    const c = await createLot(db, id, u.id, { catalogItemId: water, quantity: 5, unit: "L", locationId: balkon });

    const moved = await bulkUpdateLots(db, id, u.id, { lotIds: [a.id, b.id, c.id], op: "move", locationId: balkon });
    expect(moved.map((p) => p.lotId).sort()).toEqual([a.id, b.id].sort());
    expect(moved.every((p) => p.locationId === kiler && p.status === "active")).toBe(true);

    await consumeLot(db, id, u.id, c.id);
    const used = await bulkUpdateLots(db, id, u.id, { lotIds: [a.id, c.id], op: "discarded" });
    expect(used).toEqual([{ lotId: a.id, status: "active", locationId: balkon }]);
    const lotOf = async (lotId: string) => (await db.select().from(schema.lot).where(eq(schema.lot.id, lotId)))[0];
    expect((await lotOf(a.id)).status).toBe("discarded");

    expect(await restoreLots(db, id, u.id, used)).toBe(1);
    expect(await restoreLots(db, id, u.id, moved)).toBe(2);
    expect(await lotOf(a.id)).toMatchObject({ status: "active", locationId: kiler });
    expect(await lotOf(b.id)).toMatchObject({ status: "active", locationId: kiler });

    await expect(bulkUpdateLots(db, id, u.id, { lotIds: [a.id, randomUUID()], op: "consumed" })).rejects.toBeInstanceOf(BulkLotError);
    // Başka hanenin lotu da "bulunamadı" sayılır
    const other = await makeUser(db);
    const otherId = await onboard(db, other.id);
    await expect(bulkUpdateLots(db, otherId, other.id, { lotIds: [a.id], op: "consumed" })).rejects.toBeInstanceOf(BulkLotError);
    expect(await restoreLots(db, otherId, other.id, [{ lotId: a.id, status: "discarded", locationId: null }])).toBe(0);

    const moves = await db
      .select()
      .from(schema.auditLog)
      .where(and(eq(schema.auditLog.householdId, id), eq(schema.auditLog.action, "move")));
    expect(moves).toHaveLength(2);

    const page = await listActivity(db, id, {});
    expect(page.entries[0]).toMatchObject({ kind: "tasima", who: "Ayşe" });
    expect(page.entries.map((e) => e.verb)).toEqual(
      expect.arrayContaining(["eklendi", "taşındı", "tüketildi", "atıldı", "yeniden stoğa alındı"]),
    );
    const groups = groupActivity(page.entries);
    expect(groups.find((g) => g.kind === "tasima" && g.entries.length === 2)).toBeTruthy();

    // Süzgeç, listedeki türle aynı: geri almadaki konum değişikliği de "taşınan", yeniden stoğa alma "güncellenen"
    for (const kind of ["ekleme", "tuketim", "tasima", "guncelleme"] as const) {
      const filtered = (await listActivity(db, id, { kind })).entries;
      expect(filtered.map((e) => e.id)).toEqual(page.entries.filter((e) => e.kind === kind).map((e) => e.id));
    }
    expect((await listActivity(db, id, { kind: "tasima" })).entries).toHaveLength(4);
    expect((await listActivity(db, id, { userId: other.id })).entries).toEqual([]);
    expect((await listActivity(db, otherId, {})).entries.every((e) => e.title !== "İçme suyu" || e.userId === other.id)).toBe(true);

    const first = await listActivity(db, id, { limit: 3 });
    expect(first.entries).toHaveLength(3);
    expect(first.nextBefore).not.toBeNull();
    const second = await listActivity(db, id, { limit: 3, before: first.nextBefore });
    expect(second.entries[0].id).toBeLessThan(first.entries[2].id);
  });
});
