/**
 * Girdi doğrulaması: alışveriş listesine ekleme (bağlantı, uzunluk, sayı, plan sahipliği) ve yeni ürünle lot
 * oluşturma (yetim ürün kalmaz). PGlite ile.
 */
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";
import { listLinkSchema, addToList, listAddInputSchema, listAddItemsSchema, MAX_LIST_ADD } from "@/lib/services/list";
import { createLotWithProduct, newProductSchema } from "@/lib/services/lots";
import { createTestDb, type Seed, seedHousehold } from "../sync/db";

let db: Db;
let close: () => Promise<void>;
let seed: Seed;
let other: Seed;
let planId: string;
let foreignPlanId: string;

beforeAll(async () => {
  const t = await createTestDb();
  db = t.db;
  close = () => t.client.close();
  seed = await seedHousehold(db);
  other = await seedHousehold(db, "Komşu");
  [{ id: planId }] = await db.insert(schema.plan).values({ householdId: seed.household.id, name: "Ev", days: 14 }).returning();
  [{ id: foreignPlanId }] = await db.insert(schema.plan).values({ householdId: other.household.id, name: "Komşu", days: 14 }).returning();
});
afterAll(async () => close());

const item = (over: Record<string, unknown> = {}) => ({ catalogItemId: seed.items.su.id, quantity: 10, unit: "L", ...over });

describe("listAddInputSchema", () => {
  it("bağlantı yalnızca http(s), en çok 500 karakter; boş → null", () => {
    expect(listLinkSchema.parse("https://magaza.example/urun")).toBe("https://magaza.example/urun");
    expect(listLinkSchema.parse("  ")).toBeNull();
    expect(listLinkSchema.parse(null)).toBeNull();
    for (const bad of ["javascript:alert(1)", "data:text/html,x", "ftp://x.y", "magaza.example", `https://x.y/${"a".repeat(500)}`]) {
      expect(listLinkSchema.safeParse(bad).success, bad).toBe(false);
    }
  });

  it("miktar sonlu ve negatif olmayan sayı; birim, not ve mağaza uzunlukları sınırlı", () => {
    expect(listAddInputSchema.safeParse(item()).success).toBe(true);
    for (const quantity of [Number.NaN, Number.POSITIVE_INFINITY, -1, 1_000_001, "5"]) {
      expect(listAddInputSchema.safeParse(item({ quantity })).success, String(quantity)).toBe(false);
    }
    expect(listAddInputSchema.safeParse(item({ unit: "" })).success).toBe(false);
    expect(listAddInputSchema.safeParse(item({ unit: "x".repeat(21) })).success).toBe(false);
    expect(listAddInputSchema.safeParse(item({ note: "x".repeat(501) })).success).toBe(false);
    expect(listAddInputSchema.safeParse(item({ store: "x".repeat(61) })).success).toBe(false);
    expect(listAddInputSchema.safeParse(item({ title: "x".repeat(201) })).success).toBe(false);
    expect(listAddInputSchema.safeParse(item({ catalogItemId: "yok" })).success).toBe(false);
    expect(listAddInputSchema.safeParse(item({ planId: "yok" })).success).toBe(false);
    expect(listAddItemsSchema.safeParse(Array.from({ length: MAX_LIST_ADD + 1 }, () => item())).success).toBe(false);
  });
});

describe("addToList", () => {
  it("bu hanenin planına bağlı kalem eklenir", async () => {
    const res = await addToList(db, seed.household.id, seed.owner.id, [item({ planId, link: "https://m.example/su", note: " 2 koli " })]);
    expect(res).toEqual({ added: 1, updated: 0 });
    const [row] = await db.select().from(schema.listItem).where(eq(schema.listItem.householdId, seed.household.id));
    expect(row).toMatchObject({ planId, link: "https://m.example/su", note: "2 koli", quantity: 10 });
  });

  it("başka hanenin plan kimliği reddedilir, hiçbir şey yazılmaz", async () => {
    const before = await db.select().from(schema.listItem).where(eq(schema.listItem.householdId, seed.household.id));
    await expect(
      addToList(db, seed.household.id, seed.owner.id, [item({ catalogItemId: seed.items.konserve.id, quantity: 1, unit: "kcal" }), item({ planId: foreignPlanId })]),
    ).rejects.toThrow("Plan bulunamadı.");
    await expect(addToList(db, seed.household.id, seed.owner.id, [item({ planId: randomUUID() })])).rejects.toThrow("Plan bulunamadı.");
    const after = await db.select().from(schema.listItem).where(eq(schema.listItem.householdId, seed.household.id));
    expect(after).toHaveLength(before.length);
  });

  it("geçersiz bağlantı ya da sayı reddedilir", async () => {
    await expect(addToList(db, seed.household.id, seed.owner.id, [item({ link: "javascript:alert(1)" })])).rejects.toThrow();
    await expect(addToList(db, seed.household.id, seed.owner.id, [item({ quantity: Number.NaN })])).rejects.toThrow();
  });
});

describe("createLotWithProduct", () => {
  const productsOf = (householdId: string) => db.select().from(schema.product).where(eq(schema.product.householdId, householdId));

  it("ürün ve lot birlikte oluşturulur", async () => {
    const lot = await createLotWithProduct(
      db,
      seed.household.id,
      seed.owner.id,
      { catalogItemId: seed.items.konserve.id, locationId: seed.locations.kiler.id, quantity: 2, unit: "kcal" },
      { name: "Nohut", brand: "Burcu", barcode: "", url: "https://m.example/nohut", packSize: 400, packUnit: "g" },
    );
    const [p] = await db.select().from(schema.product).where(eq(schema.product.id, lot.productId!));
    expect(p).toMatchObject({ householdId: seed.household.id, catalogItemId: seed.items.konserve.id, name: "Nohut", barcode: null, url: "https://m.example/nohut" });
  });

  it("geçersiz başvuru (başka hanenin konumu ya da kalemi) ürün yazılmadan reddedilir", async () => {
    const before = (await productsOf(seed.household.id)).length;
    await expect(
      createLotWithProduct(
        db,
        seed.household.id,
        seed.owner.id,
        { catalogItemId: seed.items.su.id, locationId: other.locations.kiler.id, quantity: 1, unit: "L" },
        { name: "Yetim kalmamalı" },
      ),
    ).rejects.toThrow("Konum bulunamadı.");
    await expect(
      createLotWithProduct(db, seed.household.id, seed.owner.id, { catalogItemId: other.items.pil.id, quantity: 1, unit: "adet" }, { name: "Yetim 2" }),
    ).rejects.toThrow("Katalog kalemi bulunamadı.");
    expect(await productsOf(seed.household.id)).toHaveLength(before);
  });

  it("lot yazılamazsa ürün de geri alınır (tek işlem)", async () => {
    // Başka hanede aynı kimlikli bir lot var: lot eklemesi birincil anahtar hatasıyla düşer.
    const id = randomUUID();
    await db.insert(schema.lot).values({ id, householdId: other.household.id, catalogItemId: other.items.su.id, unit: "L" });
    await expect(
      createLotWithProduct(db, seed.household.id, seed.owner.id, { id, catalogItemId: seed.items.su.id, quantity: 1, unit: "L" }, { name: "Kalmamalı" }),
    ).rejects.toThrow();
    expect((await productsOf(seed.household.id)).some((p) => p.name === "Kalmamalı")).toBe(false);
  });

  it("aynı lot kimliğiyle tekrar gönderilen istek ikinci ürün oluşturmaz", async () => {
    const id = randomUUID();
    const input = { id, catalogItemId: seed.items.su.id, quantity: 1, unit: "L" };
    const first = await createLotWithProduct(db, seed.household.id, seed.owner.id, input, { name: "Tekrar" });
    const second = await createLotWithProduct(db, seed.household.id, seed.owner.id, input, { name: "Tekrar" });
    expect(second.id).toBe(first.id);
    expect((await productsOf(seed.household.id)).filter((p) => p.name === "Tekrar")).toHaveLength(1);
  });

  it("ürün bağlantısı yalnızca http(s)", () => {
    expect(newProductSchema.safeParse({ name: "x", url: "javascript:alert(1)" }).success).toBe(false);
    expect(newProductSchema.parse({ name: "x", url: "" })?.url).toBeNull();
    expect(newProductSchema.safeParse({ name: "x", packSize: Number.POSITIVE_INFINITY }).success).toBe(false);
  });
});
