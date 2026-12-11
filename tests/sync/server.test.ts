/**
 * POST /api/sync çekirdeği (lib/sync/server.ts) gerçek göçlerle PGlite üzerinde: tam/artımlı çekme,
 * sıralı uygulama, tekrar gönderimde tekillik, alan bazında çakışma, izleyici kısıtı, reddetme.
 */
import { randomUUID } from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/client";
import { auditLog, listItem, lot, product } from "@/lib/db/schema";
import { createLot, updateLot } from "@/lib/services/lots";
import type { SyncMutation } from "@/lib/sync/protocol";
import { handleSync, type SyncActor } from "@/lib/sync/server";
import { createTestDb, type Seed, seedHousehold } from "./db";

let db: Db;
let client: PGlite;
let s: Seed;
let other: Seed;

beforeAll(async () => {
  ({ db, client } = await createTestDb());
  s = await seedHousehold(db);
  other = await seedHousehold(db, "Komşu");
});
afterAll(async () => {
  await client.close();
});

const actor = (who: "owner" | "editor" | "viewer", seed: Seed = s): SyncActor => ({
  userId: seed[who].id,
  householdId: seed.household.id,
  role: who,
});
const now = () => new Date().toISOString();

function lotUpdate(lotId: string, patch: Record<string, unknown>, baseVersion: number | null, extra: Record<string, unknown> = {}): SyncMutation {
  return { id: randomUUID(), entity: "lot", op: "update", lotId, patch, baseVersion, at: now(), ...extra } as SyncMutation;
}

async function sync(a: SyncActor, mutations: unknown[], since: string | null = null) {
  const res = await handleSync(db, a, { since, mutations: mutations as Record<string, unknown>[] });
  if (res.status !== 200) throw new Error(`beklenmeyen durum ${res.status}: ${JSON.stringify(res.body)}`);
  return res.body;
}

async function newLot(over: Record<string, unknown> = {}) {
  return createLot(db, s.household.id, s.owner.id, {
    catalogItemId: s.items.su.id,
    locationId: s.locations.kiler.id,
    quantity: 10,
    unit: "L",
    dateType: "TETT",
    ...over,
  });
}

describe("tam görüntü", () => {
  it("etkin lotlar, son 30 günde tüketilenler, tüm konumlar, katalog ve hanenin ürünleri", async () => {
    const active = await newLot();
    const consumed = await newLot({ status: "consumed" });
    const old = await newLot({ status: "consumed" });
    await db.update(lot).set({ updatedAt: new Date(Date.now() - 60 * 86_400_000) }).where(eq(lot.id, old.id));
    const foreign = await createLot(db, other.household.id, other.owner.id, { catalogItemId: other.items.su.id, quantity: 1, unit: "L", dateType: "TETT" });
    const [p] = await db.insert(product).values({ householdId: s.household.id, name: "Erikli 5 L", barcode: "8690000000001", catalogItemId: s.items.su.id }).returning();

    const body = await sync(actor("viewer"), []);
    const ids = body.changes.lots.map((l) => l.id);
    expect(body.changes.full).toBe(true);
    expect(ids).toContain(active.id);
    expect(ids).toContain(consumed.id);
    expect(ids).not.toContain(old.id);
    expect(ids).not.toContain(foreign.id);
    expect(body.changes.locations.map((l) => l.name)).toEqual(["Kiler", "Balkon dolabı"]);
    expect(body.changes.locations[0].qrToken).toBe(s.locations.kiler.qrToken);
    const catalogIds = body.changes.catalog.map((c) => c.id);
    expect(catalogIds).toEqual(expect.arrayContaining([s.items.su.id, s.items.pil.id]));
    expect(catalogIds).not.toContain(other.items.pil.id); // başka hanenin özel kalemi
    expect(body.changes.products.map((x) => x.id)).toContain(p.id);
    expect(typeof body.serverTime).toBe("string");
    const l = body.changes.lots.find((x) => x.id === active.id)!;
    expect(l).toMatchObject({ quantity: 10, unit: "L", version: 1, locationId: s.locations.kiler.id });
    expect(typeof l.updatedAt).toBe("string");
  });
});

describe("mutasyonlar", () => {
  it("sırayla uygulanır; artımlı çekme yalnızca değişenleri getirir", async () => {
    const a = await newLot();
    const b = await newLot();
    // İmleç payının (30 sn) dışında kalsınlar: yalnızca bu istekte değişen lot gelmeli.
    await db.update(lot).set({ updatedAt: new Date(Date.now() - 5 * 60_000) }).where(eq(lot.householdId, s.household.id));
    const first = await sync(actor("editor"), []);
    const ms = [
      lotUpdate(a.id, { quantity: 7 }, 1),
      lotUpdate(a.id, { quantity: 6 }, 1),
      lotUpdate(a.id, { expiresOn: "2027-08-31", datePrecision: "month" }, 1),
      lotUpdate(a.id, { locationId: s.locations.balkon.id }, 1, { action: "move" }),
      lotUpdate(a.id, {}, 1),
    ];
    const body = await sync(actor("editor"), ms, first.serverTime);
    expect(body.applied).toEqual(ms.map((m) => m.id));
    expect(body.conflicts).toEqual([]); // aynı kişinin zincirleme değişiklikleri çakışma değildir
    expect(body.rejected).toEqual([]);
    expect(body.changes.full).toBe(false);
    const ids = body.changes.lots.map((l) => l.id);
    expect(ids).toContain(a.id);
    expect(ids).not.toContain(b.id);
    const got = body.changes.lots.find((l) => l.id === a.id)!;
    expect(got).toMatchObject({ quantity: 6, expiresOn: "2027-08-31", datePrecision: "month", locationId: s.locations.balkon.id, version: 5 });
    expect(got.lastVerifiedAt).not.toBeNull();
    const actions = await db.select({ action: auditLog.action }).from(auditLog).where(eq(auditLog.entityId, a.id));
    expect(actions.map((x) => x.action)).toEqual(expect.arrayContaining(["sync", "move"]));
  });

  it("çevrimdışı oluşturulan lot ve ürün: istemci kimliğiyle, tekrar gönderimde tek kayıt", async () => {
    const productId = randomUUID();
    const lotId = randomUUID();
    const ms: SyncMutation[] = [
      {
        id: randomUUID(),
        entity: "product",
        op: "create",
        productId,
        at: now(),
        patch: { catalogItemId: s.items.konserve.id, brand: "Dardanel", name: "Ton balığı", barcode: "8690000000002", packSize: 160, packUnit: "g", imageUrl: null, source: "manual", kcalPerPack: 317 },
      },
      {
        id: randomUUID(),
        entity: "lot",
        op: "create",
        lotId,
        at: now(),
        patch: { catalogItemId: s.items.konserve.id, productId, locationId: s.locations.kiler.id, quantity: 3, unit: "adet", dateType: "TETT", expiresOn: "2028-05-31", datePrecision: "month" },
      },
    ];
    const once = await sync(actor("editor"), ms);
    const twice = await sync(actor("editor"), ms); // yanıt kaybolmuş, kuyruk yeniden gönderdi
    expect(once.applied).toHaveLength(2);
    expect(twice.applied).toHaveLength(2);
    expect(twice.rejected).toEqual([]);
    const rows = await db.select().from(lot).where(eq(lot.id, lotId));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ productId, quantity: 3, datePrecision: "month" });
    const prows = await db.select().from(product).where(eq(product.id, productId));
    expect(prows).toHaveLength(1);
    expect(prows[0]).toMatchObject({ householdId: s.household.id, barcode: "8690000000002", kcalPerPack: 317, valveType: null });
    expect(twice.changes.products.map((p) => p.id)).toContain(productId);
  });

  it("ürün kaydı başka hanedeyse lot ürünsüz eklenir", async () => {
    const [foreign] = await db.insert(product).values({ householdId: other.household.id, name: "Komşunun ürünü" }).returning();
    const lotId = randomUUID();
    const body = await sync(actor("editor"), [
      { id: randomUUID(), entity: "lot", op: "create", lotId, at: now(), patch: { catalogItemId: s.items.su.id, productId: foreign.id, quantity: 1, unit: "L", dateType: "TETT" } },
    ]);
    expect(body.rejected).toEqual([]);
    const [row] = await db.select().from(lot).where(eq(lot.id, lotId));
    expect(row.productId).toBeNull();
  });

  it("alan bazında son yazan kazanır; başkasının değiştirdiği alan çakışma olarak bildirilir", async () => {
    const l = await newLot({ quantity: 5 });
    // Sahip çevrimiçi: miktarı 8 yaptı (sürüm 2)
    await updateLot(db, s.household.id, s.owner.id, l.id, { quantity: 8 }, { action: "update" });
    // Düzenleyici sürüm 1'i görmüşken çevrimdışı: miktar 2, tarih girdi
    const m1 = lotUpdate(l.id, { quantity: 2 }, 1);
    const m2 = lotUpdate(l.id, { expiresOn: "2027-08-31", datePrecision: "month" }, 1);
    const body = await sync(actor("editor"), [m1, m2]);
    expect(body.applied).toEqual([m1.id, m2.id]);
    expect(body.conflicts).toEqual([{ mutationId: m1.id, lotId: l.id, fields: ["quantity"] }]);
    const got = body.changes.lots.find((x) => x.id === l.id)!;
    expect(got).toMatchObject({ quantity: 2, expiresOn: "2027-08-31" });
  });

  it("geçersiz ve uygulanamayan mutasyonlar yalnızca kendilerini düşürür", async () => {
    const l = await newLot();
    const foreignLot = await createLot(db, other.household.id, other.owner.id, { catalogItemId: other.items.su.id, quantity: 1, unit: "L", dateType: "TETT" });
    const good = lotUpdate(l.id, { quantity: 1 }, 1);
    const bad = { id: randomUUID(), entity: "lot", op: "update", lotId: l.id, patch: { quantity: -5 }, baseVersion: 1, at: now() };
    const missing = lotUpdate(randomUUID(), { quantity: 1 }, 1);
    const foreign = lotUpdate(foreignLot.id, { quantity: 99 }, 1);
    const badLocation = lotUpdate(l.id, { locationId: other.locations.kiler.id }, 1);
    const body = await sync(actor("editor"), [bad, missing, foreign, badLocation, good]);
    expect(body.applied).toEqual([good.id]);
    expect(body.rejected.map((r) => r.mutationId)).toEqual([bad.id, missing.id, foreign.id, badLocation.id]);
    expect(body.rejected[0].error).toMatch(/^Geçersiz değer/);
    expect(body.rejected[1].error).toBe("Lot bulunamadı.");
    const [untouched] = await db.select().from(lot).where(eq(lot.id, foreignLot.id));
    expect(untouched.quantity).toBe(1);
    // Reddedilen lotun güncel hali yanıtta (istemci iyimser değişikliği geri alabilsin)
    expect(body.changes.lots.map((x) => x.id)).toContain(l.id);
  });

  it("izleyici değişiklik gönderemez (403) ama çekebilir", async () => {
    const l = await newLot();
    const res = await handleSync(db, actor("viewer"), { since: null, mutations: [lotUpdate(l.id, { quantity: 1 }, 1)] as never });
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: "read_only" });
    const [row] = await db.select().from(lot).where(eq(lot.id, l.id));
    expect(row.quantity).toBe(10);
    const pull = await handleSync(db, actor("viewer"), { since: null, mutations: [] });
    expect(pull.status).toBe(200);
  });

  it("pull: false → yalnızca gönderir", async () => {
    const l = await newLot();
    const res = await handleSync(db, actor("owner"), { since: null, mutations: [lotUpdate(l.id, { quantity: 4 }, 1)] as never, pull: false });
    expect(res.status).toBe(200);
    if (res.status !== 200) return;
    expect(res.body.applied).toHaveLength(1);
    expect(res.body.changes).toEqual({ full: false, lots: [], locations: [], catalog: [], products: [] });
  });
});

describe("alışveriş listesi", () => {
  const create = (over: Record<string, unknown> = {}) => ({
    id: randomUUID(),
    entity: "lot",
    op: "create",
    lotId: randomUUID(),
    patch: { catalogItemId: s.items.su.id, quantity: 5, unit: "L", dateType: "TETT" },
    settleList: true,
    at: now(),
    ...over,
  });
  const openWater = () =>
    db
      .select({ quantity: listItem.quantity, checked: listItem.checked })
      .from(listItem)
      .where(and(eq(listItem.householdId, s.household.id), eq(listItem.catalogItemId, s.items.su.id)));

  it("yeni giren ürün satırı bir kez düşürür; tekrar gönderim ve tarihe göre bölme düşürmez", async () => {
    await db.insert(listItem).values({ householdId: s.household.id, catalogItemId: s.items.su.id, title: "İçme suyu", quantity: 10, unit: "L" });
    const first = create();
    const body = await sync(actor("editor"), [first]);
    expect(body.settled).toMatchObject([{ title: "İçme suyu", done: false, remaining: 5, unit: "L" }]);

    const resent = await sync(actor("editor"), [{ ...first, id: randomUUID() }]);
    expect(resent.applied).toHaveLength(1);
    expect(resent.settled).toBeUndefined();
    expect(await openWater()).toEqual([{ quantity: 5, checked: false }]);

    const split = await sync(actor("editor"), [create({ settleList: undefined })]);
    expect(split.applied).toHaveLength(1);
    expect(split.settled).toBeUndefined();
    expect(await openWater()).toEqual([{ quantity: 5, checked: false }]);

    const last = await sync(actor("editor"), [create()]);
    expect(last.settled).toMatchObject([{ done: true, remaining: 0 }]);
    expect(await openWater()).toEqual([{ quantity: 5, checked: true }]);
  });
});
