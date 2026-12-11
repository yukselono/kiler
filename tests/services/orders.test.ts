/**
 * Siparişler (SPEC §5.7): listeden sipariş oluşturma, satır satır teslim alma ve sipariş durumu,
 * teslim alınan satırdan lot, sipariş silme.
 */
import type { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";
import { addToList, listItems, listPageRows } from "@/lib/services/list";
import { createLot } from "@/lib/services/lots";
import { createOrder, createOrderFromList, linkReceivedLine, listOrders, markLineReceived, ownedOrderLine, pendingLineOfListItem } from "@/lib/services/orders";
import { createImportTestDb, makeHouseholdFixture } from "../import/db";
import { catalogId, TODAY } from "./helpers";

let db: Db;
let client: PGlite;
let ctx: Awaited<ReturnType<typeof makeHouseholdFixture>>;
let other: Awaited<ReturnType<typeof makeHouseholdFixture>>;
let water: string;
let tablets: string;

beforeAll(async () => {
  ({ db, client } = await createImportTestDb());
  ctx = await makeHouseholdFixture(db);
  other = await makeHouseholdFixture(db);
  water = await catalogId(db, "icme-suyu");
  tablets = await catalogId(db, "su-aritma-tableti");
}, 60_000);

afterAll(async () => {
  await client?.close();
});

async function linesOf(orderId: string) {
  // Sıralama JS'te (Türkçe): veritabanı harmanlaması "İ"yi sona atabilir
  const rows = await db.select().from(schema.orderLine).where(eq(schema.orderLine.orderId, orderId));
  return rows.sort((a, b) => a.title.localeCompare(b.title, "tr"));
}

async function orderStatus(orderId: string) {
  const [o] = await db.select({ status: schema.orders.status }).from(schema.orders).where(eq(schema.orders.id, orderId));
  return o.status;
}

describe("listeden sipariş", () => {
  it("seçilen kalemler sipariş satırı olur, listede alındı işaretlenir ve not düşülür", async () => {
    await addToList(db, ctx.householdId, ctx.userId, [
      { catalogItemId: water, quantity: 20, unit: "L" },
      { catalogItemId: tablets, quantity: 3, unit: "adet" },
      { catalogItemId: null, title: "Mum", quantity: 6, unit: "adet" },
    ]);
    const items = await listItems(db, ctx.householdId);
    const chosen = items.filter((i) => i.catalogItemId);
    const o = await createOrderFromList(db, ctx.householdId, ctx.userId, chosen.map((i) => i.id), {
      site: "Migros",
      orderNo: "M-42",
      orderedOn: TODAY,
      eta: "2026-12-12",
    });
    expect(o).toMatchObject({ householdId: ctx.householdId, site: "Migros", orderNo: "M-42", orderedOn: TODAY, status: "placed" });

    const lines = await linesOf(o.id);
    // Ölçü birimli kalemde birim başlığa yazılır ve adet 1 olur; adet biriminde miktar adet olarak geçer
    expect(lines.map((l) => ({ title: l.title, quantity: l.quantity, eta: l.eta, catalogItemId: l.catalogItemId }))).toEqual([
      { title: "İçme suyu (20 L)", quantity: 1, eta: "2026-12-12", catalogItemId: water },
      { title: "Su arıtma tableti", quantity: 3, eta: "2026-12-12", catalogItemId: tablets },
    ]);

    const after = await listItems(db, ctx.householdId, { includeChecked: true });
    for (const i of after.filter((x) => x.catalogItemId)) {
      expect(i).toMatchObject({ checked: true, checkedBy: ctx.userId, note: "Sipariş: Migros #M-42" });
    }
    // Seçilmeyen kalem açık kalır
    expect(after.find((x) => x.title === "Mum")).toMatchObject({ checked: false, note: null });
  });

  it("başka hanenin liste kalemiyle sipariş açılmaz; hiçbir şey yazılmaz", async () => {
    await addToList(db, other.householdId, other.userId, [{ catalogItemId: water, quantity: 5, unit: "L" }]);
    const [foreign] = await listItems(db, other.householdId);
    const before = (await listOrders(db, ctx.householdId)).length;
    await expect(
      createOrderFromList(db, ctx.householdId, ctx.userId, [foreign.id], { site: "Migros" }),
    ).rejects.toThrow(/Liste kalemi bulunamadı/);
    expect(await listOrders(db, ctx.householdId)).toHaveLength(before);
    const [still] = await listItems(db, other.householdId);
    expect(still.checked).toBe(false);
  });

  it("başka hanenin özel kalemi satıra bağlanmaz (bağ sessizce kaldırılır)", async () => {
    const [foreignItem] = await db
      .insert(schema.catalogItem)
      .values({ householdId: other.householdId, slug: `komsu-${Date.now()}`, name: "Komşunun kalemi", category: "Gıda", unit: "adet" })
      .returning();
    const o = await createOrder(db, ctx.householdId, { site: "Bim", lines: [{ title: "X", catalogItemId: foreignItem.id }] });
    const [line] = await linesOf(o.id);
    expect(line.catalogItemId).toBeNull();
    expect(line.quantity).toBe(1);
  });
});

describe("teslim alma", () => {
  it("satırlar tek tek gelir: hepsi gelince sipariş teslim edildi; geri alınınca kargoda", async () => {
    const o = await createOrder(db, ctx.householdId, {
      site: "Hepsiburada",
      lines: [
        { title: "A — su", quantity: 2, catalogItemId: water },
        { title: "B — tablet", quantity: 1, catalogItemId: tablets },
      ],
    });
    const [a, b] = await linesOf(o.id);

    await markLineReceived(db, ctx.householdId, a.id, TODAY);
    expect(await orderStatus(o.id)).toBe("placed");
    await markLineReceived(db, ctx.householdId, b.id, "2026-12-10");
    expect(await orderStatus(o.id)).toBe("delivered");

    // Tekrar işaretlemek ilk teslim tarihini korur
    await markLineReceived(db, ctx.householdId, a.id, "2026-12-11");
    expect((await linesOf(o.id))[0].receivedOn).toBe(TODAY);

    // Bir satırın teslimi geri alınırsa sipariş "kargoda"ya döner
    await markLineReceived(db, ctx.householdId, b.id, TODAY, false);
    const lines = await linesOf(o.id);
    expect(lines.map((l) => l.receivedOn)).toEqual([TODAY, null]);
    expect(await orderStatus(o.id)).toBe("shipped");
  });

  it("teslim alınan satırdan lot: lot satıra bağlanır, sipariş listesinde kalem bilgisi gelir", async () => {
    const o = await createOrder(db, ctx.householdId, { site: "Eczane", lines: [{ title: "Tablet kutusu", quantity: 2, catalogItemId: tablets }] });
    const [line] = await linesOf(o.id);
    await markLineReceived(db, ctx.householdId, line.id, TODAY);
    const lot = await createLot(db, ctx.householdId, ctx.userId, {
      catalogItemId: tablets,
      quantity: 2,
      unit: "adet",
      dateType: "SKT",
      expiresOn: "2029-01-31",
      datePrecision: "month",
      orderLineId: line.id,
      locationId: ctx.locationId,
    });
    expect(lot).toMatchObject({ orderLineId: line.id, locationId: ctx.locationId, quantity: 2, expiresOn: "2029-01-31" });

    const listed = (await listOrders(db, ctx.householdId)).find((x) => x.order.id === o.id)!;
    expect(listed.order.status).toBe("delivered");
    expect(listed.lines).toHaveLength(1);
    expect(listed.lines[0].item?.slug).toBe("su-aritma-tableti");
    expect(listed.lines[0].line.receivedOn).toBe(TODAY);
  });

  it("elle yazılmış satır seçilen kaleme bağlanır; siparişin geldiği liste satırı da “Stokta” olur", async () => {
    await addToList(db, ctx.householdId, ctx.userId, [{ catalogItemId: null, title: "tabletler", quantity: 2, unit: "kutu" }]);
    const find = async (id: string) => (await listPageRows(db, ctx.householdId)).bought.find((r) => r.li.id === id);
    const [first] = (await listItems(db, ctx.householdId)).filter((i) => i.title === "tabletler");
    const o = await createOrderFromList(db, ctx.householdId, ctx.userId, [first.id], { site: "Eczane", orderNo: "1" });
    // Aynı adla verilen ikinci sipariş: bağlanan satır siparişin kendi satırı olmalı
    await addToList(db, ctx.householdId, ctx.userId, [{ catalogItemId: null, title: "tabletler", quantity: 2, unit: "kutu" }]);
    const [second] = (await listItems(db, ctx.householdId)).filter((i) => i.title === "tabletler");
    await createOrderFromList(db, ctx.householdId, ctx.userId, [second.id], { site: "Eczane", orderNo: "2" });

    const [line] = await linesOf(o.id);
    expect(line).toMatchObject({ title: "tabletler (2 kutu)", catalogItemId: null });
    await createLot(db, ctx.householdId, ctx.userId, { catalogItemId: tablets, quantity: 2, unit: "adet", orderLineId: line.id });
    await linkReceivedLine(db, other.householdId, line.id, tablets); // başka hane: değişmez
    expect((await linesOf(o.id))[0].catalogItemId).toBeNull();

    await linkReceivedLine(db, ctx.householdId, line.id, tablets);
    expect((await linesOf(o.id))[0].catalogItemId).toBe(tablets);
    expect(await find(first.id)).toMatchObject({ li: { catalogItemId: tablets }, stocked: true });
    expect(await find(second.id)).toMatchObject({ li: { catalogItemId: null }, stocked: false });

    // Kaleme bağlı satır bir daha değişmez
    await linkReceivedLine(db, ctx.householdId, line.id, water);
    expect((await linesOf(o.id))[0].catalogItemId).toBe(tablets);
  });

  describe("listeden stoğa eklenen ürünün sipariş satırı", () => {
    /** Listeye bir satır ekleyip siparişe çevirir. */
    async function order(title: string, meta: { site: string; orderNo?: string }, catalogItemId: string | null = null) {
      await addToList(db, ctx.householdId, ctx.userId, [{ catalogItemId, title, quantity: 2, unit: "adet" }]);
      const row = (await listItems(db, ctx.householdId)).find((i) => i.title === title)!;
      const o = await createOrderFromList(db, ctx.householdId, ctx.userId, [row.id], meta);
      return { listId: row.id, orderId: o.id, lineId: (await linesOf(o.id))[0].id };
    }
    const pending = (id: string, householdId = ctx.householdId) => pendingLineOfListItem(db, householdId, id);
    const setOrder = (id: string, set: Partial<schema.Order>) => db.update(schema.orders).set(set).where(eq(schema.orders.id, id));
    const longAgo = new Date(Date.now() - 3 * 86_400_000);

    it("satırın kendi siparişi bulunur; teslim alınınca bir daha bulunmaz", async () => {
      const a = await order("kulaklık", { site: "Trendyol", orderNo: "A" });
      const b = await order("kulaklık", { site: "Trendyol", orderNo: "B" });
      expect(await pending(a.listId)).toBe(a.lineId);
      expect(await pending(b.listId)).toBe(b.lineId);
      expect(await pending(a.listId, other.householdId)).toBeNull();

      await markLineReceived(db, ctx.householdId, a.lineId, TODAY);
      // Teslim alınan siparişin yerine, aynı adlı öteki sipariş teslim alınmış olmamalı
      await setOrder(b.orderId, { createdAt: longAgo });
      expect(await pending(a.listId)).toBeNull();
      expect(await pending(b.listId)).toBe(b.lineId);
    });

    it("kaleme bağlı satır başlığı değişse de, sipariş sonradan düzenlense de bulunur", async () => {
      const a = await order("Düdük", { site: "Bauhaus" }, await catalogId(db, "duduk"));
      await db.update(schema.orderLine).set({ title: "Fox 40" }).where(eq(schema.orderLine.id, a.lineId));
      await setOrder(a.orderId, { site: "Bauhaus Kartal", orderNo: "77" });
      expect(await pending(a.listId)).toBe(a.lineId);
      // Hem site hem an değişmişse tahmin edilmez
      await setOrder(a.orderId, { createdAt: longAgo });
      expect(await pending(a.listId)).toBeNull();
    });

    it("iptal edilen sipariş, siparişsiz ve işareti kaldırılmış satır bulunmaz", async () => {
      const a = await order("şemsiye", { site: "Amazon" });
      await setOrder(a.orderId, { status: "cancelled" });
      expect(await pending(a.listId)).toBeNull();
      await setOrder(a.orderId, { status: "placed" });
      expect(await pending(a.listId)).toBe(a.lineId);
      await db.update(schema.listItem).set({ checked: false, checkedAt: null }).where(eq(schema.listItem.id, a.listId));
      expect(await pending(a.listId)).toBeNull();
      await db.update(schema.listItem).set({ checked: true, checkedAt: new Date(), note: "mavi olsun" }).where(eq(schema.listItem.id, a.listId));
      expect(await pending(a.listId)).toBeNull();
    });
  });

  it("başka hanenin satırı teslim alınamaz ve bulunamaz", async () => {
    const o = await createOrder(db, other.householdId, { site: "Bim", lines: [{ title: "Pil" }] });
    const [line] = await linesOf(o.id);
    expect(await ownedOrderLine(db, ctx.householdId, line.id)).toBeNull();
    await expect(markLineReceived(db, ctx.householdId, line.id, TODAY)).rejects.toThrow(/bulunamadı/);
    expect((await linesOf(o.id))[0].receivedOn).toBeNull();
  });

  it("sipariş silinince satırları da silinir; satırdan oluşan lot stokta kalır", async () => {
    const o = await createOrder(db, ctx.householdId, { site: "Migros", lines: [{ title: "Su", quantity: 1, catalogItemId: water }] });
    const [line] = await linesOf(o.id);
    const lot = await createLot(db, ctx.householdId, ctx.userId, { catalogItemId: water, quantity: 5, unit: "L", orderLineId: line.id });
    // deleteOrderAction ile aynı: hane kontrolünden sonra sipariş satırı silinir
    await db.delete(schema.orders).where(eq(schema.orders.id, o.id));
    expect(await linesOf(o.id)).toEqual([]);
    const [kept] = await db.select().from(schema.lot).where(eq(schema.lot.id, lot.id));
    expect(kept).toMatchObject({ status: "active", quantity: 5 });
  });
});
