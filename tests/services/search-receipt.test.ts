/** Genel arama (SPEC §5.16) ve fişten toplu stoğa ekleme (SPEC §5.15). */
import type { PGlite } from "@electric-sql/pglite";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";
import { addToList } from "@/lib/services/list";
import { withFoodPack } from "@/lib/inventory/food-pack";
import { createLot } from "@/lib/services/lots";
import { createOrder } from "@/lib/services/orders";
import { addReceiptLots } from "@/lib/services/receipt";
import { matchesTerms, searchHousehold, searchTerms } from "@/lib/services/search";
import { createImportTestDb } from "../import/db";
import { makeUser } from "../settings/db";
import { catalogId, onboard, TODAY } from "./helpers";

let db: Db;
let client: PGlite;

beforeAll(async () => {
  ({ db, client } = await createImportTestDb());
}, 60_000);

afterAll(async () => {
  await client?.close();
});

const hits = async (householdId: string, q: string) =>
  Object.fromEntries((await searchHousehold(db, householdId, q, TODAY)).map((g) => [g.id, g.hits.map((h) => h.title)]));

describe("genel arama", () => {
  it("Türkçe karakter ve büyük harf fark etmez; her sözcük geçmeli; tek harf aranmaz", () => {
    expect(searchTerms("  İçme  SUYU ")).toEqual(["icme", "suyu"]);
    expect(searchTerms("a")).toEqual([]);
    expect(matchesTerms(["seker"], "Toz şeker 1 kg")).toBe(true);
    expect(matchesTerms(["icme", "su"], "İçme suyu", "Kiler")).toBe(true);
    expect(matchesTerms(["icme", "pil"], "İçme suyu")).toBe(false);
  });

  it("stok, kalem, konum, liste, sipariş ve sayfaları gruplar; bağlantılar doğru yere gider", async () => {
    const u = await makeUser(db);
    const id = await onboard(db, u.id);
    const [kiler] = await db.select().from(schema.location).where(and(eq(schema.location.householdId, id), eq(schema.location.name, "Kiler")));
    const lot = await createLot(db, id, u.id, { catalogItemId: await catalogId(db, "icme-suyu"), quantity: 10, unit: "L", locationId: kiler.id });
    await addToList(db, id, u.id, [{ catalogItemId: null, title: "Kibrit (uzun)", quantity: 2, unit: "kutu", store: "Bim" }]);
    await createOrder(db, id, { site: "Hepsiburada", orderedOn: TODAY, lines: [{ title: "Powerbank 20000 mAh" }] });

    const water = await searchHousehold(db, id, "ICME suyu", TODAY);
    const stock = water.find((g) => g.id === "stok")!;
    expect(stock.hits[0]).toMatchObject({ title: "İçme suyu", href: `/envanter/${lot.id}` });
    expect(stock.hits[0].detail).toContain("Kiler");
    expect(water.find((g) => g.id === "kalem")?.hits[0]).toMatchObject({ title: "İçme suyu", href: "/envanter?q=%C4%B0%C3%A7me%20suyu" });

    expect(await hits(id, "kiler")).toMatchObject({ stok: ["İçme suyu"], konum: ["Kiler"] });
    expect((await hits(id, "kibrit")).liste).toEqual(["Kibrit (uzun)"]);
    expect((await hits(id, "bim")).liste).toEqual(["Kibrit (uzun)"]);
    expect((await hits(id, "powerbank")).siparis).toEqual(["Hepsiburada"]);
    expect((await hits(id, "tatbikat")).sayfa).toEqual(["Aile tatbikatı"]);
    expect((await hits(id, "fis")).sayfa).toContain("Fişten toplu ekle");

    // Stokta olmayan kalem "stoğa ekle"ye, görevler hiç çıkmaz
    const radio = (await searchHousehold(db, id, "radyo", TODAY)).find((g) => g.id === "kalem")!;
    expect(radio.hits[0].href).toMatch(/^\/envanter\/yeni\?kalem=/);
    expect(await searchHousehold(db, id, "x", TODAY)).toEqual([]);
    expect(await searchHousehold(db, id, "zzqqxx", TODAY)).toEqual([]);
  });

  it("başka hanenin verisi çıkmaz", async () => {
    const a = await makeUser(db);
    const b = await makeUser(db);
    const ha = await onboard(db, a.id);
    const hb = await onboard(db, b.id);
    await addToList(db, ha, a.id, [{ catalogItemId: null, title: "Zümrüt kavanozu", quantity: 1, unit: "adet" }]);
    expect((await hits(ha, "zumrut")).liste).toEqual(["Zümrüt kavanozu"]);
    expect(await hits(hb, "zumrut")).toEqual({});
  });
});

describe("fişten toplu ekleme", () => {
  it("satırlar tarihsiz lot olur (kalemin tarih türüyle), fiyat ve alış günüyle; liste satırı düşer", async () => {
    const u = await makeUser(db);
    const id = await onboard(db, u.id);
    const water = await catalogId(db, "icme-suyu");
    const [kiler] = await db.select().from(schema.location).where(and(eq(schema.location.householdId, id), eq(schema.location.name, "Kiler")));
    await addToList(db, id, u.id, [{ catalogItemId: water, quantity: 10, unit: "L" }]);
    const [item] = await db.select().from(schema.catalogItem).where(eq(schema.catalogItem.id, water));

    const res = await addReceiptLots(
      db,
      id,
      u.id,
      { locationId: kiler.id, acquiredOn: "2026-12-08", store: "Migros", rows: [{ catalogItemId: water, quantity: 10, unit: "L", price: 59.9, text: "SU 5L" }] },
      TODAY,
    );
    expect(res.created).toBe(1);
    expect(res.settled).toEqual([expect.objectContaining({ done: true, before: { quantity: 10, note: null } })]);

    const lots = await db.select().from(schema.lot).where(eq(schema.lot.householdId, id));
    expect(lots).toEqual([
      expect.objectContaining({
        catalogItemId: water,
        locationId: kiler.id,
        quantity: 10,
        unit: "L",
        dateType: item.dateTypeDefault,
        expiresOn: null,
        acquiredOn: "2026-12-08",
        price: 59.9,
        note: "Fiş (Migros): SU 5L",
      }),
    ]);
    const list = await db.select().from(schema.listItem).where(eq(schema.listItem.householdId, id));
    expect(list[0].checked).toBe(true);
  });

  it("PDF faturadan eklenen lotun notu “Fatura” der", async () => {
    const u = await makeUser(db);
    const id = await onboard(db, u.id);
    const water = await catalogId(db, "icme-suyu");
    await addReceiptLots(db, id, u.id, { source: "fatura", store: "Trendyol", rows: [{ catalogItemId: water, quantity: 20, unit: "L", text: "Su 5 L" }] }, TODAY);
    const [lot] = await db.select().from(schema.lot).where(eq(schema.lot.householdId, id));
    expect(lot.note).toBe("Fatura (Trendyol): Su 5 L");
  });

  it("katalogda olmayan satır kategorisiyle hane kalemi olur; aynı ad ikinci kez açılmaz", async () => {
    const u = await makeUser(db);
    const id = await onboard(db, u.id);
    const add = (rows: Parameters<typeof addReceiptLots>[3]["rows"]) => addReceiptLots(db, id, u.id, { source: "fatura", rows }, TODAY);
    await add([
      { newItem: { name: "Domates çorbası", category: "Gıda" }, quantity: 2, unit: "adet" },
      { newItem: { name: "domates ÇORBASI", category: "Gıda" }, quantity: 1, unit: "adet" },
      { newItem: { name: "Buzdolabı poşeti", category: "Pişirme" }, quantity: 1, unit: "adet" },
      // Genel katalogda aynı adlı kalem var: yenisi açılmaz
      { newItem: { name: "İçme suyu", category: "Su" }, quantity: 5, unit: "L" },
    ]);
    await add([{ newItem: { name: "Domates çorbası", category: "Gıda" }, quantity: 3, unit: "adet" }]);

    const own = await db.select().from(schema.catalogItem).where(eq(schema.catalogItem.householdId, id));
    expect(own.map((i) => [i.name, i.category, i.dateTypeDefault]).sort()).toEqual([
      ["Buzdolabı poşeti", "Pişirme", "none"],
      ["Domates çorbası", "Gıda", "TETT"],
    ]);
    const lots = await db.select().from(schema.lot).where(eq(schema.lot.householdId, id));
    const soup = own.find((i) => i.name === "Domates çorbası")!;
    expect(lots.filter((l) => l.catalogItemId === soup.id).map((l) => [l.quantity, l.dateType]).sort()).toEqual([[1, "TETT"], [2, "TETT"], [3, "TETT"]]);
    expect(lots.some((l) => l.quantity === 5)).toBe(true);
    // Ne kalem ne yeni ad: reddedilir
    await expect(add([{ quantity: 1, unit: "adet" }])).rejects.toThrow();
  });

  it("marketin sitesinde bulunan ürün lota bağlanır; aynı ürünün satırları tek kayıtta toplanır", async () => {
    const u = await makeUser(db);
    const id = await onboard(db, u.id);
    const product = { name: "Füme ton balığı", brand: "Örnek", packSize: 75, packUnit: "g", kcalPerPack: 145, url: "https://www.migros.com.tr/ornek-p-1" };
    const row = { newItem: { name: "Füme ton balığı", category: "Gıda" as const }, quantity: 6, unit: "kutu", text: "ORNEK FUME TON 3LU", product };
    await addReceiptLots(db, id, u.id, { store: "Migros", rows: [{ ...row, price: 324.95 }, { ...row, price: 324.95 }] }, TODAY);
    const products = await db.select().from(schema.product).where(eq(schema.product.householdId, id));
    expect(products).toEqual([expect.objectContaining(product)]);
    const lots = await db.select().from(schema.lot).where(eq(schema.lot.householdId, id));
    expect(lots.map((l) => [l.productId, l.quantity, l.unit, l.price])).toEqual([[products[0].id, 12, "kutu", 649.9]]);
    // Gıda günü ürünün kendi kalorisini sayar; fişteki "3LU" yeniden bölünmez
    const counted = withFoodPack({ quantity: 6, unit: "kutu", product }, { slug: "x", unit: "kcal", category: "Gıda" }, { product: product.name, receipt: row.text });
    expect([counted.quantity, counted.product?.kcalPerPack]).toEqual([6, 145]);
    await expect(addReceiptLots(db, id, u.id, { rows: [{ ...row, product: { ...product, url: "javascript:alert(1)" } }] }, TODAY)).rejects.toThrow();
  });

  it("fişte ayrı basılan aynı satırlar birleşir; başka çeşit, başka yazı ve başka birim ayrı kalır", async () => {
    const u = await makeUser(db);
    const id = await onboard(db, u.id);
    const base = { newItem: { name: "Bal karışımı", category: "Gıda" as const }, quantity: 1, unit: "paket", price: 129.95, text: "ORNEK BAL" };
    const up = { name: "Up", url: "https://www.migros.com.tr/up-p-1" };
    const res = await addReceiptLots(
      db,
      id,
      u.id,
      {
        rows: [
          { ...base, product: up },
          { ...base, product: { name: "Zen", url: "https://www.migros.com.tr/zen-p-1" } },
          { ...base, product: up },
          { ...base, text: "ORNEK CAY" },
          { ...base, text: "Örnek  Çay", price: null },
          { ...base, text: "ORNEK CAY", unit: "adet" },
        ],
      },
      TODAY,
    );
    expect(res.created).toBe(4);
    const lots = await db.select().from(schema.lot).where(eq(schema.lot.householdId, id));
    expect(lots.map((l) => [l.quantity, l.unit, l.price]).sort()).toEqual([[1, "adet", 129.95], [1, "paket", 129.95], [2, "paket", 259.9], [2, "paket", null]].sort());
  });

  it("geçersiz ya da başka hanenin kalemi: hiçbir satır yazılmaz", async () => {
    const u = await makeUser(db);
    const id = await onboard(db, u.id);
    const water = await catalogId(db, "icme-suyu");
    await expect(addReceiptLots(db, id, u.id, { rows: [] }, TODAY)).rejects.toThrow();
    await expect(
      addReceiptLots(
        db,
        id,
        u.id,
        {
          rows: [
            { catalogItemId: water, quantity: 5, unit: "L" },
            { catalogItemId: "00000000-0000-4000-8000-000000000999", quantity: 1, unit: "adet" },
          ],
        },
        TODAY,
      ),
    ).rejects.toThrow();
    expect(await db.select().from(schema.lot).where(eq(schema.lot.householdId, id))).toEqual([]);
  });
});
