/**
 * Stoğa giren ürün alışveriş listesinden düşer (SPEC §5.6): katalog kalemi ya da elle yazılan ad eşleşirse satır
 * işaretlenir, eklenen miktar azsa kalan miktarla açık kalır.
 */
import type { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";
import { listTitleMatches, noteForQuantity, remainingAfter, settledMessage } from "@/lib/list-settle";
import { addToList, settleListForLot } from "@/lib/services/list";
import { createTestDb, type Seed, seedHousehold } from "../sync/db";

describe("elle yazılan satırın adı", () => {
  const product = (name: string | null, brand: string | null = null, itemName = "Protein konservesi (ton, sardalya, kavurma)") => ({ name, brand, itemName });

  it.each([
    ["ton balığı", product("Zeytinyağlı Ton Balığı", "Dardanel")],
    ["Dardanel ton", product("Ton Balığı", "Dardanel")],
    ["ton balık", product("Ton Balığı", "Dardanel")],
    ["2 paket süt", product("Yarım Yağlı Süt 1 L", "Pınar", "Kahvaltılık ve süt (UHT süt, yulaf)")],
    ["SÜT", product("Keçi Sütü", null, "Kahvaltılık ve süt (UHT süt, yulaf)")],
    ["Prima", product("Aktif Bebek 4 Beden", "Prima", "Bebek bezi")],
    ["bez", product("Bebek Bezi", "Sleepy", "Bebek bezi")],
    ["pil", product("Longlife", "Varta", "Pil AAA")],
    ["pil", product("Alkalin Pil AA", "Duracell", "Pil AA")],
    ["su", product("Doğal Kaynak Suyu", "Erikli", "İçme suyu")],
    ["içme suyu", product("Doğal Kaynak Suyu", "Erikli", "İçme suyu")],
    ["ıslak mendil", product(null, null, "Islak mendil (genel)")],
    ["tuvalet kağıdı", product(null, null, "Tuvalet kâğıdı")],
  ])("“%s” eşleşir", (title, p) => expect(listTitleMatches(title, p)).toBe(true));

  it.each([
    ["süt", product("Süt Kremi", "Nivea", "Pişik kremi")],
    ["kavurma", product("Ton Balığı", "Dardanel")],
    ["kavurma", product(null)],
    ["limon", product("Limonata", "Uludağ", "İçme suyu")],
    ["su", product("Çamaşır Suyu", "Domestos", "Kokusuz çamaşır suyu (su arıtma için)")],
    ["su", product("Vişneli Meyve Suyu", "Cappy", "Kuru meyve (kayısı, incir, üzüm)")],
    ["pil AAA", product("Alkalin Pil AA", "Duracell", "Pil AA")],
    ["ton balığı", product("Nohut", "Yurt", "Baklagil konservesi (nohut, barbunya)")],
    ["2 adet", product("Ton Balığı")],
  ])("“%s” eşleşmez", (title, p) => expect(listTitleMatches(title, p)).toBe(false));
});

describe("kalan miktar", () => {
  const item = (over: object = {}) => ({ slug: "x", name: "X", category: "Gıda", unit: "adet", packSize: null, packUnit: null, kcalPerPack: null, ...over });

  it("aynı birimde düşer; yeten ya da aşan miktar sıfırlar", () => {
    const lot = { quantity: 2, unit: "adet", product: null, item: item() };
    expect(remainingAfter({ quantity: 6, unit: "adet" }, lot)).toBe(4);
    expect(remainingAfter({ quantity: 2, unit: "adet" }, lot)).toBe(0);
    expect(remainingAfter({ quantity: 1, unit: "adet" }, lot)).toBe(0);
  });

  it("paket ve adet 1'e 1; paket boyutu ölçüye çevrilir", () => {
    const tuna = item({ unit: "kcal", packSize: 160, packUnit: "g", kcalPerPack: 300 });
    expect(remainingAfter({ quantity: 5, unit: "paket" }, { quantity: 3, unit: "adet", product: { packSize: 80, packUnit: "g", kcalPerPack: 157 }, item: tuna })).toBe(2);
    const water = item({ unit: "L", packSize: 5, packUnit: "L" });
    expect(remainingAfter({ quantity: 20, unit: "L" }, { quantity: 2, unit: "şişe", product: null, item: water })).toBe(10);
    expect(remainingAfter({ quantity: 3, unit: "şişe" }, { quantity: 5, unit: "L", product: null, item: water })).toBe(2);
  });

  it("çevrilemeyen birimde satır alınmış sayılır", () => {
    expect(remainingAfter({ quantity: 3, unit: "L" }, { quantity: 1, unit: "adet", product: null, item: item() })).toBe(0);
  });

  it("plandan gelen not yeni miktara uyar, kullanıcının notu değişmez", () => {
    expect(noteForQuantity("13 × 5 L · Erikli", 65, 60)).toBe("12 × 5 L · Erikli");
    expect(noteForQuantity("≈ 24.000 kcal", 60, 30)).toBe("≈ 12.000 kcal");
    expect(noteForQuantity("büyük boy", 4, 2)).toBe("büyük boy");
    expect(noteForQuantity(null, 4, 2)).toBeNull();
  });
});

it("bildirim metni", () => {
  const row = (title: string, done = true, remaining = 0) => ({ id: title, title, done, remaining, unit: "adet", before: { quantity: 5, note: null } });
  expect(settledMessage([row("Süt")])).toBe("Alışveriş listesinde işaretlendi: Süt.");
  expect(settledMessage([row("Süt"), row("Pil", false, 4)])).toBe("Alışveriş listesinde işaretlendi: Süt. Listede kalan: Pil (4 adet).");
  expect(settledMessage(["a", "b", "c", "d", "e"].map((t) => row(t)))).toBe("Alışveriş listesinde işaretlendi: a, b, c ve 2 kalem daha.");
});

describe("settleListForLot", () => {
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
  });

  const rows = async (householdId = s.household.id) =>
    (await db.select().from(schema.listItem).where(eq(schema.listItem.householdId, householdId))).sort((a, b) => a.title.localeCompare(b.title, "tr"));
  const settle = (over: object = {}) =>
    settleListForLot(db, s.household.id, s.editor.id, { catalogItemId: s.items.su.id, productId: null, quantity: 10, unit: "L", ...over });

  it("aynı kalemin satırını işaretler, başka haneye ve kaleme dokunmaz", async () => {
    await addToList(db, s.household.id, s.owner.id, [
      { catalogItemId: s.items.su.id, quantity: 10, unit: "L" },
      { catalogItemId: s.items.pil.id, quantity: 4, unit: "adet" },
    ]);
    await addToList(db, other.household.id, other.owner.id, [{ catalogItemId: s.items.su.id, quantity: 10, unit: "L" }]);
    const settled = await settle();
    expect(settled).toMatchObject([{ title: "İçme suyu", done: true, remaining: 0, before: { quantity: 10, note: null } }]);
    const [su, pil] = await rows();
    expect(su).toMatchObject({ title: "İçme suyu", checked: true, checkedBy: s.editor.id, quantity: 10 });
    expect(su.checkedAt).toBeInstanceOf(Date);
    expect(pil.checked).toBe(false);
    expect((await rows(other.household.id))[0].checked).toBe(false);
    // İşaretli satır bir daha düşmez
    expect(await settle()).toEqual([]);
  });

  it("az miktar eklenince satır kalan miktarla açık kalır", async () => {
    await addToList(db, s.household.id, s.owner.id, [{ catalogItemId: s.items.su.id, quantity: 65, unit: "L", note: "13 × 5 L" }]);
    expect(await settle({ quantity: 5 })).toMatchObject([{ done: false, remaining: 60, before: { quantity: 65, note: "13 × 5 L" } }]);
    expect((await rows())[0]).toMatchObject({ checked: false, quantity: 60, note: "12 × 5 L" });
  });

  it("elle yazılan satır ürünün adıyla eşleşir", async () => {
    const [tuna] = await db
      .insert(schema.product)
      .values({ householdId: s.household.id, catalogItemId: s.items.konserve.id, brand: "Dardanel", name: "Ton Balığı", packSize: 160, packUnit: "g" })
      .returning();
    await addToList(db, s.household.id, s.owner.id, [
      { catalogItemId: null, title: "ton balığı", quantity: 1, unit: "adet" },
      { catalogItemId: null, title: "ekmek", quantity: 1, unit: "adet" },
    ]);
    const settled = await settle({ catalogItemId: s.items.konserve.id, productId: tuna.id, quantity: 1, unit: "adet" });
    expect(settled.map((x) => x.title)).toEqual(["ton balığı"]);
    expect((await rows()).map((r) => [r.title, r.checked])).toEqual([
      ["ekmek", false],
      ["ton balığı", true],
    ]);
  });

  it("miktarı sıfır olan lot listeyi değiştirmez", async () => {
    await addToList(db, s.household.id, s.owner.id, [{ catalogItemId: s.items.su.id, quantity: 10, unit: "L" }]);
    expect(await settle({ quantity: 0 })).toEqual([]);
  });
});
