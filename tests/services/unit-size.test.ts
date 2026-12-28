/** "Bir adet kaç litre?" ve taşırken açılan konum (SPEC §5.4, §5.17). */
import type { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";
import { openLocation } from "@/lib/services/household";
import { listLocations, listLots } from "@/lib/services/inventory";
import { createLot } from "@/lib/services/lots";
import { loadHouseholdModel } from "@/lib/services/model";
import { createProduct, setLotUnitSize } from "@/lib/services/products";
import { getPlanStock, recomputeTargets } from "@/lib/services/targets";
import { getLotUse, loadUseRates, setLotUseRate } from "@/lib/services/use-rates";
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

async function setup() {
  const u = await makeUser(db);
  const id = await onboard(db, u.id);
  await recomputeTargets(db, id, { today: TODAY });
  const water = async () => {
    const model = await loadHouseholdModel(db, id);
    const stock = await getPlanStock(db, model, model.plans.find((p) => !p.evacuation)!, TODAY);
    return stock.lines.find((l) => l.slug === "icme-suyu")!.lots.reduce((n, l) => n + l.amount, 0);
  };
  return { u, id, water };
}

describe("setLotUnitSize", () => {
  it("6 adet su 9 L olunca plan 54 L sayar; ürünün öteki kayıtları da değişir", async () => {
    const { u, id, water } = await setup();
    const itemId = await catalogId(db, "icme-suyu");
    const p = await createProduct(db, id, { catalogItemId: itemId, brand: "Pınarbaşı", name: "Su" });
    const a = await createLot(db, id, u.id, { catalogItemId: itemId, productId: p.id, quantity: 6, unit: "adet" });
    await createLot(db, id, u.id, { catalogItemId: itemId, productId: p.id, quantity: 1, unit: "adet" });
    expect(await water()).toBe(35);
    await setLotUnitSize(db, id, u.id, a.id, { size: 9, unit: "L" });
    expect(await water()).toBe(63);
  });

  it("ürünü olmayan kayda ürün açar, adı değişmez", async () => {
    const { u, id, water } = await setup();
    const a = await createLot(db, id, u.id, { catalogItemId: await catalogId(db, "icme-suyu"), quantity: 2, unit: "adet" });
    await setLotUnitSize(db, id, u.id, a.id, { size: 19, unit: "L" });
    expect(await water()).toBe(38);
    const [row] = await listLots(db, id, TODAY);
    expect(row).toMatchObject({ title: "İçme suyu", product: { packSize: 19, packUnit: "L", householdId: id } });
  });

  it("başka hanenin kaydını ve geçersiz boyutu değiştirmez", async () => {
    const [mine, other] = [await setup(), await setup()];
    const a = await createLot(db, other.id, other.u.id, { catalogItemId: await catalogId(db, "icme-suyu"), quantity: 2, unit: "adet" });
    await expect(setLotUnitSize(db, mine.id, mine.u.id, a.id, { size: 9, unit: "L" })).rejects.toThrow("Kayıt bulunamadı");
    await expect(setLotUnitSize(db, other.id, other.u.id, a.id, { size: 0, unit: "L" })).rejects.toThrow();
    expect(await other.water()).toBe(10);
  });
});

describe("openLocation", () => {
  it("yeni konum açar; aynı adla ikinci kez açmaz; ısıtılmayan yere donma testi ekler", async () => {
    const { id } = await setup();
    const before = (await listLocations(db, id)).length;
    const first = await openLocation(db, id, { name: "Arka Balkon", heated: false }, TODAY);
    expect(await openLocation(db, id, { name: " arka balkon ", heated: true }, TODAY)).toBe(first);
    const all = await listLocations(db, id);
    expect(all).toHaveLength(before + 1);
    expect(all.find((l) => l.id === first)).toMatchObject({ name: "Arka Balkon", heated: false });
    const checks = await db.select().from(schema.check).where(eq(schema.check.locationId, first!));
    expect(checks.map((c) => c.kind)).toEqual(["freeze_test"]);
  });
});

describe("çift yazılan marka", () => {
  it("envanterde bir kez görünür; eski adla saklanan tüketim hızı kaybolmaz", async () => {
    const { u, id } = await setup();
    const itemId = await catalogId(db, "kuru-gida");
    const p = await createProduct(db, id, { catalogItemId: itemId, brand: "Kuzey", name: "Kuzey Makarna", packSize: 500, packUnit: "g" });
    const a = await createLot(db, id, u.id, { catalogItemId: itemId, productId: p.id, quantity: 4, unit: "paket", dateType: "TETT", expiresOn: "2028-01-01" });
    expect((await listLots(db, id, TODAY))[0].title).toBe("Kuzey Makarna");
    await db.insert(schema.useRate).values({ householdId: id, productKey: "kuru-gida|kuzey kuzey makarna|paket", perMonth: 9 });
    expect(await getLotUse(db, id, a.id, TODAY)).toMatchObject({ custom: true, perMonth: expect.closeTo(9) });
    // Yeni hız eskisinin yerine geçer, tahmine dönünce ikisi de silinir
    await setLotUseRate(db, id, a.id, 3, TODAY);
    expect(await loadUseRates(db, id)).toEqual({ "kuru-gida|kuzey makarna|paket": 3 });
    await setLotUseRate(db, id, a.id, null, TODAY);
    expect(await loadUseRates(db, id)).toEqual({});
  });
});
