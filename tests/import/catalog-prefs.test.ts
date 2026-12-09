/**
 * Kalem tercihleri (SPEC §5.3, §6.2), liste mağazasının hatırlanması (§5.6) ve valf / mama hedeflerinin
 * veritabanı üzerinden uçtan uca hesaplanması (PGlite).
 */
import type { PGlite } from "@electric-sql/pglite";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";
import { rememberStore, saveCatalogPref } from "@/lib/services/catalog-prefs";
import { loadHouseholdModel } from "@/lib/services/model";
import { getPlanStock, recomputeTargets } from "@/lib/services/targets";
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

async function pref(catalogItemId: string) {
  const [row] = await db
    .select()
    .from(schema.catalogPref)
    .where(and(eq(schema.catalogPref.householdId, ctx.householdId), eq(schema.catalogPref.catalogItemId, catalogItemId)));
  return row ?? null;
}

beforeAll(async () => {
  ({ db, client } = await createImportTestDb());
  ctx = await makeHouseholdFixture(db);
  other = await makeHouseholdFixture(db);
  await db.insert(schema.person).values([
    { householdId: ctx.householdId, nickname: "A", birthDate: "1986-01-01", sex: "male" },
    { householdId: ctx.householdId, nickname: "B", birthDate: "1990-01-01", sex: "female" },
  ]);
}, 60_000);

afterAll(async () => {
  await client?.close();
});

describe("kalem tercihleri", () => {
  it("tercih edilen ürün: paket yuvarlaması ve etiket kalorisi gerekçede", async () => {
    const id = await itemId("hazir-yemek-konservesi");
    const [p] = await db
      .insert(schema.product)
      .values({ householdId: ctx.householdId, catalogItemId: id, brand: "Tat", name: "Etli fasulye", packSize: 400, packUnit: "g", kcalPerPack: 452 })
      .returning();
    await saveCatalogPref(db, ctx.householdId, { catalogItemId: id, preferredProductId: p.id, preferredSource: "Migros", priority: "kritik", checkIntervalDays: null });
    // Katalogla aynı değerler saklanmaz
    expect(await pref(id)).toMatchObject({ preferredProductId: p.id, preferredSource: null, priority: null, checkIntervalDays: null });

    await recomputeTargets(db, ctx.householdId, { today: TODAY });
    const model = await loadHouseholdModel(db, ctx.householdId);
    const stock = await getPlanStock(db, model, model.plans[0], TODAY);
    const line = stock.lines.find((l) => l.slug === "hazir-yemek-konservesi")!;
    expect(line.target.pack).toMatchObject({ size: 452, unit: "kcal", productName: "Tat Etli fasulye" });
    expect(line.target.reason).toContain("Paket kalorisi etiketten: Tat Etli fasulye, 452 kcal/paket");
  });

  it("öncelik tercihi kuralın önceliğine üstün gelir; mağaza ve kontrol sıklığı saklanır", async () => {
    const id = await itemId("icme-suyu");
    const [lot] = await db
      .insert(schema.lot)
      .values({ householdId: ctx.householdId, catalogItemId: id, quantity: 19, unit: "L" })
      .returning();
    await db.insert(schema.check).values({
      householdId: ctx.householdId,
      lotId: lot.id,
      catalogItemId: id,
      kind: "kit_review",
      intervalDays: 180,
      lastDoneOn: "2026-12-01",
      nextDueOn: "2027-05-30",
    });
    const r = await saveCatalogPref(db, ctx.householdId, {
      catalogItemId: id,
      preferredProductId: null,
      preferredSource: "Su bayii",
      priority: "onemli",
      checkIntervalDays: 90,
    });
    expect(r.checksUpdated).toBe(1);
    expect(await pref(id)).toMatchObject({ preferredSource: "Su bayii", priority: "onemli", checkIntervalDays: 90 });
    const [c] = await db.select().from(schema.check).where(eq(schema.check.lotId, lot.id));
    expect(c).toMatchObject({ intervalDays: 90, nextDueOn: "2027-03-01" });

    await recomputeTargets(db, ctx.householdId, { today: TODAY });
    const model = await loadHouseholdModel(db, ctx.householdId);
    const stock = await getPlanStock(db, model, model.plans[0], TODAY);
    const water = stock.lines.find((l) => l.slug === "icme-suyu")!;
    expect(water.target.priority).toBe("onemli");
    expect(water.target.reason).toContain("Öncelik hane tercihiyle Önemli (önerilen: Kritik).");
  });

  it("başka hanenin ürünü ya da başka kalemin ürünü seçilemez; not ve saklama ipucu korunur", async () => {
    const id = await itemId("icme-suyu");
    await db
      .update(schema.catalogPref)
      .set({ note: "Merdiven altı", storageHint: { text: "serin" } })
      .where(and(eq(schema.catalogPref.householdId, ctx.householdId), eq(schema.catalogPref.catalogItemId, id)));
    const [foreign] = await db
      .insert(schema.product)
      .values({ householdId: other.householdId, catalogItemId: id, name: "Başka hane suyu", packSize: 5, packUnit: "L" })
      .returning();
    await expect(
      saveCatalogPref(db, ctx.householdId, { catalogItemId: id, preferredProductId: foreign.id, preferredSource: null, priority: null, checkIntervalDays: null }),
    ).rejects.toThrow(/bu kaleme ait değil/);
    const [wrongItem] = await db
      .insert(schema.product)
      .values({ householdId: ctx.householdId, catalogItemId: await itemId("pil-aa"), name: "Pil", packSize: 4, packUnit: "adet" })
      .returning();
    await expect(
      saveCatalogPref(db, ctx.householdId, { catalogItemId: id, preferredProductId: wrongItem.id, preferredSource: null, priority: null, checkIntervalDays: null }),
    ).rejects.toThrow(/bu kaleme ait değil/);

    await saveCatalogPref(db, ctx.householdId, { catalogItemId: id, preferredProductId: null, preferredSource: null, priority: null, checkIntervalDays: null });
    expect(await pref(id)).toMatchObject({ preferredSource: null, priority: null, checkIntervalDays: null, note: "Merdiven altı", storageHint: { text: "serin" } });
  });

  it("başka hanenin özel kalemine tercih yazılamaz", async () => {
    const [own] = await db
      .insert(schema.catalogItem)
      .values({ householdId: other.householdId, slug: "h-ozel", name: "Özel", category: "Gıda", unit: "adet" })
      .returning();
    await expect(
      saveCatalogPref(db, ctx.householdId, { catalogItemId: own.id, preferredProductId: null, preferredSource: "Migros", priority: null, checkIntervalDays: null }),
    ).rejects.toThrow(/Kalem bulunamadı/);
    await expect(rememberStore(db, ctx.householdId, own.id, "Migros")).rejects.toThrow(/Kalem bulunamadı/);
  });

  it("listede seçilen mağaza hatırlanır; katalogla aynıysa temizlenir; diğer tercihler korunur", async () => {
    const id = await itemId("pil-aa");
    await rememberStore(db, ctx.householdId, id, "Bauhaus");
    expect((await pref(id))?.preferredSource).toBe("Bauhaus");
    const water = await itemId("icme-suyu");
    await saveCatalogPref(db, ctx.householdId, { catalogItemId: water, preferredProductId: null, preferredSource: null, priority: "iyi", checkIntervalDays: null });
    await rememberStore(db, ctx.householdId, water, "Hepsiburada");
    expect(await pref(water)).toMatchObject({ preferredSource: "Hepsiburada", priority: "iyi" });
    await rememberStore(db, ctx.householdId, water, "Migros"); // katalog: Migros
    expect(await pref(water)).toMatchObject({ preferredSource: null, priority: "iyi" });
  });
});

describe("valf tipi ve evcil hayvan maması (veritabanıyla)", () => {
  it("uyumsuz kartuşlar sayılmaz ve stok notu verir; mama hedefi oluşur", async () => {
    await db.update(schema.household).set({ stoveValveType: "vidali" }).where(eq(schema.household.id, ctx.householdId));
    await db.insert(schema.pet).values({ householdId: ctx.householdId, name: "Pamuk", species: "Kedi", foodGPerDay: 60, waterLPerDay: 0.25 });
    const gas = await itemId("kamp-ocagi-kartus");
    const [vidali] = await db
      .insert(schema.product)
      .values({ householdId: ctx.householdId, catalogItemId: gas, name: "Vidalı kartuş 230 g", packSize: 230, packUnit: "g", valveType: "vidali" })
      .returning();
    await db.insert(schema.lot).values([
      { householdId: ctx.householdId, catalogItemId: gas, quantity: 4, unit: "adet" }, // ürün yok → katalog: MSF-1a
      { householdId: ctx.householdId, catalogItemId: gas, productId: vidali.id, quantity: 2, unit: "adet" },
    ]);
    await recomputeTargets(db, ctx.householdId, { today: TODAY });
    const model = await loadHouseholdModel(db, ctx.householdId);
    const stock = await getPlanStock(db, model, model.plans[0], TODAY);
    const line = stock.lines.find((l) => l.slug === "kamp-ocagi-kartus")!;
    expect(line.current).toBe(2);
    expect(line.mismatched).toBe(4);
    expect(line.stockNote).toContain("Vidalı (EN 417 / Lindal)");
    expect(line.target.note).toContain("Ocak valf tipi: Vidalı");

    const cat = stock.lines.find((l) => l.slug === "kedi-mamasi-kuru")!;
    expect(cat.target).toMatchObject({ quantity: 0.9, unit: "kg" });
    expect(cat.gap).toBe(0.9);
  });
});

describe("ürün kaydı (paket kalorisi, valf tipi)", () => {
  it("oluşturma ve güncelleme; başka hanenin ve genel ürün düzenlenemez", async () => {
    const { createProduct, updateProduct } = await import("@/lib/services/products");
    const food = await itemId("kuru-gida");
    const p = await createProduct(db, ctx.householdId, { catalogItemId: food, brand: "", name: "Pirinç", packSize: 1, packUnit: "kg", kcalPerPack: 3600, barcode: "" });
    expect(p).toMatchObject({ householdId: ctx.householdId, brand: null, barcode: null, packSize: 1, packUnit: "kg", kcalPerPack: 3600, source: "manual" });
    const u = await updateProduct(db, ctx.householdId, p.id, { kcalPerPack: 3500, packSize: 2 });
    expect(u).toMatchObject({ kcalPerPack: 3500, packSize: 2, packUnit: "kg", version: p.version + 1 });
    // Birimsiz paket boyutu saklanmaz
    const n = await updateProduct(db, ctx.householdId, p.id, { packUnit: null });
    expect(n).toMatchObject({ packSize: null, packUnit: null });
    await expect(updateProduct(db, other.householdId, p.id, { name: "Ele geçirildi" })).rejects.toThrow(/düzenlenemez/);
    const [global] = await db.insert(schema.product).values({ householdId: null, catalogItemId: food, name: "Genel" }).returning();
    await expect(updateProduct(db, ctx.householdId, global.id, { name: "x" })).rejects.toThrow(/düzenlenemez/);
    await expect(createProduct(db, ctx.householdId, { catalogItemId: food, name: "x", valveType: "yok" as never })).rejects.toThrow();
    const gas = await createProduct(db, ctx.householdId, { catalogItemId: await itemId("kamp-ocagi-kartus"), name: "Kartuş", valveType: "delmeli" });
    expect(gas.valveType).toBe("delmeli");
  });
});
