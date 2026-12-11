/**
 * Alınan liste kaleminin stoğa geçmesi ve geçmiş alışverişler (SPEC §5.6): kalem önerisi, miktar, elle yazılan satırın
 * katalog kalemine bağlanması, sayfa satırları.
 */
import type { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { listStockDefaults, orderStockDefaults, suggestItem } from "@/lib/catalog/picker";
import type { Db } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";
import { addToList, linkBoughtItem, listPageRows } from "@/lib/services/list";
import { createLot } from "@/lib/services/lots";
import { createTestDb, type Seed, seedHousehold } from "../sync/db";

describe("elle yazılan satır için kalem önerisi", () => {
  const items = ["Düdük", "Pil AA", "Pil AAA", "İçme suyu", "Islak mendil (genel)"].map((name, i) => ({ id: String(i), name, category: "X" }));

  it.each([
    ["düdük", "Düdük"],
    ["2 adet Düdük", "Düdük"],
    ["pil aa", "Pil AA"],
    ["su", "İçme suyu"],
    ["ıslak mendil", "Islak mendil (genel)"],
    ["düdük (2 çift)", "Düdük"], // listeden verilen siparişte birim başlığa yazılır
  ])("“%s” → %s", (title, name) => expect(suggestItem(items, title)?.name).toBe(name));

  it.each(["pil", "ekmek", "2 adet"])("“%s” için önerilmez", (title) => expect(suggestItem(items, title)).toBeNull());
});

describe("listeden stoğa geçen miktar", () => {
  const water = { unit: "L", packSize: 5, packUnit: "L" };
  const tuna = { unit: "kcal", packSize: 160, packUnit: "g" };
  const whistle = { unit: "adet", packSize: null, packUnit: null };

  it("satır kalemin ölçüsündeyse miktar aynen gelir", () => {
    expect(listStockDefaults(water, { quantity: 20, unit: "L" })).toEqual({ unit: "L", step: 5, quantity: 20 });
    expect(listStockDefaults(whistle, { quantity: 2, unit: "adet" })).toEqual({ unit: "adet", step: 1, quantity: 2 });
  });

  it("paket ve şişe sayısı çevrilir; kalorili kalemde paket sayısı kalır", () => {
    expect(listStockDefaults(water, { quantity: 3, unit: "şişe" })).toEqual({ unit: "L", step: 5, quantity: 15 });
    expect(listStockDefaults(tuna, { quantity: 5, unit: "paket" })).toEqual({ unit: "adet", step: 1, quantity: 5 });
  });

  it("ölçü birimleri çevrilir; çevrilemeyende bir paketten başlanır", () => {
    expect(listStockDefaults(water, { quantity: 1500, unit: "ml" })).toEqual({ unit: "L", step: 5, quantity: 1.5 });
    expect(listStockDefaults(tuna, { quantity: 2400, unit: "kcal" })).toEqual({ unit: "adet", step: 1, quantity: 1 });
    expect(listStockDefaults(whistle, { quantity: 250, unit: "g" })).toEqual({ unit: "adet", step: 1, quantity: 1 });
  });
});

it("siparişten stoğa geçen miktar: başlıktaki miktar çevrilebiliyorsa oradan, yoksa adetten", () => {
  const water = { unit: "L", packSize: 5, packUnit: "L" };
  const diapers = { unit: "adet", packSize: null, packUnit: null };
  expect(orderStockDefaults(water, { title: "İçme suyu (20 L)", quantity: 1 })).toEqual({ unit: "L", step: 5, quantity: 20 });
  expect(orderStockDefaults(water, { title: "Erikli (0.5 L)", quantity: 12 })).toEqual({ unit: "L", step: 5, quantity: 6 });
  expect(orderStockDefaults(water, { title: "Erikli Su", quantity: 6 })).toEqual({ unit: "L", step: 5, quantity: 30 });
  expect(orderStockDefaults(diapers, { title: "mum (3 paket)", quantity: 1 }).quantity).toBe(3);
  expect(orderStockDefaults(diapers, { title: "Bez (4 beden)", quantity: 2 }).quantity).toBe(2);
});

describe("alınan satırlar", () => {
  let db: Db;
  let client: PGlite;
  let s: Seed;
  let other: Seed;

  beforeAll(async () => {
    ({ db, client } = await createTestDb());
    s = await seedHousehold(db);
    other = await seedHousehold(db, "Komşu");
  }, 60_000);
  afterAll(async () => {
    await client?.close();
  });
  beforeEach(async () => {
    await db.delete(schema.listItem);
    await db.delete(schema.lot);
  });

  async function add(title: string, checkedAt: Date | null, catalogItemId: string | null = null, seed = s) {
    await addToList(db, seed.household.id, seed.owner.id, [{ catalogItemId, title, quantity: 1, unit: "adet" }]);
    const [row] = await db.select().from(schema.listItem).where(eq(schema.listItem.title, title));
    if (checkedAt) await db.update(schema.listItem).set({ checked: true, checkedAt }).where(eq(schema.listItem.id, row.id));
    return row.id;
  }
  const linked = async (id: string) => (await db.select().from(schema.listItem).where(eq(schema.listItem.id, id)))[0].catalogItemId;

  it("elle yazılan satır stoğa geçince kaleme bağlanır ve “Stokta” sayılır", async () => {
    const id = await add("kalem pil", new Date());
    expect((await listPageRows(db, s.household.id)).bought).toMatchObject([{ stocked: false }]);
    const l = await createLot(db, s.household.id, s.editor.id, { catalogItemId: s.items.pil.id, quantity: 4, unit: "adet" });
    // Satır bağlanmadan stoğa girdiği bilinemez
    expect((await listPageRows(db, s.household.id)).bought[0].stocked).toBe(false);
    await linkBoughtItem(db, s.household.id, id, l.catalogItemId);
    expect((await listPageRows(db, s.household.id)).bought).toMatchObject([{ li: { id, catalogItemId: s.items.pil.id }, stocked: true }]);
  });

  it("açık, zaten bağlı ya da başka hanenin satırı bağlanmaz", async () => {
    const open = await add("açık", null);
    const water = await add("su", new Date(), s.items.su.id);
    const foreign = await add("komşu", new Date(), null, other);
    for (const id of [open, water, foreign]) await linkBoughtItem(db, s.household.id, id, s.items.pil.id);
    expect(await linked(open)).toBeNull();
    expect(await linked(water)).toBe(s.items.su.id);
    expect(await linked(foreign)).toBeNull();
  });

  it("alınacaklar ve alınanlar ayrı gelir; eski alışverişler de en yeni önce durur", async () => {
    const day = (n: number) => new Date(Date.now() - n * 86_400_000);
    await add("alınacak", null);
    await add("geçen ay", day(30));
    await add("bugün", day(0));
    await add("üç gün önce", day(3));
    await add("komşununki", day(1), null, other);
    const { open, bought } = await listPageRows(db, s.household.id);
    expect(open.map((r) => r.li.title)).toEqual(["alınacak"]);
    expect(open[0].stocked).toBe(false);
    expect(bought.map((r) => r.li.title)).toEqual(["bugün", "üç gün önce", "geçen ay"]);
  });
});
