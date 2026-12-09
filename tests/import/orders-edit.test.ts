/** Sipariş düzenleme, kaleme bağlama ve harcama kategorisi (SPEC §5.7). */
import type { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { receiveDefaults, searchCatalog } from "@/lib/catalog/picker";
import type { Db } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";
import { getDashboard } from "@/lib/services/dashboard";
import { createLot } from "@/lib/services/lots";
import { createOrder, markLineReceived, updateOrder, updateOrderLine } from "@/lib/services/orders";
import { createImportTestDb, makeHouseholdFixture } from "./db";

const TODAY = "2026-12-09";

let db: Db;
let client: PGlite;
let ctx: Awaited<ReturnType<typeof makeHouseholdFixture>>;
let other: Awaited<ReturnType<typeof makeHouseholdFixture>>;

async function itemId(slug: string) {
  const [row] = await db.select({ id: schema.catalogItem.id }).from(schema.catalogItem).where(eq(schema.catalogItem.slug, slug));
  return row.id;
}

beforeAll(async () => {
  ({ db, client } = await createImportTestDb());
  ctx = await makeHouseholdFixture(db);
  other = await makeHouseholdFixture(db);
}, 60_000);

afterAll(async () => {
  await client?.close();
});

describe("sipariş düzenleme", () => {
  it("elle satır kaleme bağlanır; adet, tutar, teslim tarihi değişir; harcama kalemin kategorisine yazılır", async () => {
    const o = await createOrder(db, ctx.householdId, { site: "Migros", orderedOn: "2026-12-01", lines: [{ title: "Erikli 5 L", quantity: 2, amount: 60 }] });
    const [line] = await db.select().from(schema.orderLine).where(eq(schema.orderLine.orderId, o.id));
    expect(line.catalogItemId).toBeNull();

    let dash = await getDashboard(db, ctx.householdId, TODAY);
    expect(dash.spending).toEqual([["Diğer", 60]]);

    const water = await itemId("icme-suyu");
    const updated = await updateOrderLine(db, ctx.householdId, line.id, { catalogItemId: water, quantity: 6, amount: 89.7, eta: "2026-12-12" });
    expect(updated).toMatchObject({ catalogItemId: water, quantity: 6, amount: 89.7, eta: "2026-12-12", title: "Erikli 5 L" });
    dash = await getDashboard(db, ctx.householdId, TODAY);
    expect(dash.spending).toEqual([["Su", 89.7]]);

    // Yalnızca verilen alanlar değişir; null bağlantıyı kaldırır
    const unlinked = await updateOrderLine(db, ctx.householdId, line.id, { catalogItemId: null });
    expect(unlinked).toMatchObject({ catalogItemId: null, quantity: 6, eta: "2026-12-12" });

    const o2 = await updateOrder(db, ctx.householdId, o.id, { site: "Hepsiburada", orderNo: "HB-1", note: null });
    expect(o2).toMatchObject({ site: "Hepsiburada", orderNo: "HB-1", orderedOn: "2026-12-01" });
  });

  it("başka hanenin satırı/siparişi ve kalemi kullanılamaz; geçersiz değerler reddedilir", async () => {
    const o = await createOrder(db, ctx.householdId, { site: "Bauhaus", lines: [{ title: "Kartuş", quantity: 4 }] });
    const [line] = await db.select().from(schema.orderLine).where(eq(schema.orderLine.orderId, o.id));
    await expect(updateOrderLine(db, other.householdId, line.id, { quantity: 1 })).rejects.toThrow(/bulunamadı/);
    await expect(updateOrder(db, other.householdId, o.id, { site: "x" })).rejects.toThrow(/bulunamadı/);
    const [foreignItem] = await db
      .insert(schema.catalogItem)
      .values({ householdId: other.householdId, slug: "h-komsu", name: "Komşu", category: "Gıda", unit: "adet" })
      .returning();
    await expect(updateOrderLine(db, ctx.householdId, line.id, { catalogItemId: foreignItem.id })).rejects.toThrow(/Kalem bulunamadı/);
    await expect(updateOrderLine(db, ctx.householdId, line.id, { quantity: 0 })).rejects.toThrow();
    await expect(updateOrderLine(db, ctx.householdId, line.id, { eta: "2026-02-30" })).rejects.toThrow();
  });

  it("teslim alma: lot oluşur ve satır teslim alındı olur (stok formu işlemiyle aynı adımlar)", async () => {
    const gas = await itemId("kamp-ocagi-kartus");
    const o = await createOrder(db, ctx.householdId, { site: "Bauhaus", lines: [{ title: "Kartuş 4'lü", quantity: 4, catalogItemId: gas }] });
    const [line] = await db.select().from(schema.orderLine).where(eq(schema.orderLine.orderId, o.id));
    await markLineReceived(db, ctx.householdId, line.id, TODAY);
    const lot = await createLot(db, ctx.householdId, ctx.userId, {
      catalogItemId: gas,
      quantity: 4,
      unit: "adet",
      dateType: "SKT",
      expiresOn: "2031-12-31",
      datePrecision: "month",
      orderLineId: line.id,
    });
    expect(lot).toMatchObject({ quantity: 4, expiresOn: "2031-12-31", datePrecision: "month" });
    const [after] = await db.select().from(schema.orderLine).where(eq(schema.orderLine.id, line.id));
    expect(after.receivedOn).toBe(TODAY);
    const [order] = await db.select().from(schema.orders).where(eq(schema.orders.id, o.id));
    expect(order.status).toBe("delivered");
  });
});

describe("teslim alma varsayılanları ve kalem arama", () => {
  it("ölçü birimli kalemde adet × paket; sayım biriminde adet; kalori kaleminde paket adedi", () => {
    expect(receiveDefaults({ unit: "L", packSize: 5, packUnit: "L" }, 6)).toEqual({ unit: "L", step: 5, quantity: 30 });
    expect(receiveDefaults({ unit: "adet", packSize: 4, packUnit: "adet" }, 3)).toEqual({ unit: "adet", step: 1, quantity: 3 });
    expect(receiveDefaults({ unit: "kcal", packSize: 400, packUnit: "g" }, 12)).toEqual({ unit: "adet", step: 1, quantity: 12 });
    expect(receiveDefaults({ unit: "L", packSize: null, packUnit: null }, 2)).toEqual({ unit: "L", step: 1, quantity: 2 });
  });

  it("arama: Türkçe harf duyarsız, tüm kelimeler, ad başı önce", () => {
    const items = [
      { id: "1", name: "İçme suyu", category: "Su" },
      { id: "2", name: "Kamp ocağı kartuşu", category: "Pişirme" },
      { id: "3", name: "Kaynatma gazı (kartuş)", category: "Su" },
      { id: "4", name: "Pil (AA)", category: "Enerji" },
    ];
    expect(searchCatalog(items, "icme").map((i) => i.id)).toEqual(["1"]);
    expect(searchCatalog(items, "KARTUS").map((i) => i.id)).toEqual(["2", "3"]); // kelime başı eşleşme önce
    expect(searchCatalog(items, "kartuş gaz").map((i) => i.id)).toEqual(["3"]);
    expect(searchCatalog(items, "enerji").map((i) => i.id)).toEqual(["4"]);
    expect(searchCatalog(items, "")).toHaveLength(4);
  });
});
