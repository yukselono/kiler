/** Bağlantıdan tamamlama (SPEC §5.22) ve görev işareti (§5.3): kalem açma/düzeltme, ürünün yinelenmemesi, kalori ve plan. */
import type { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";
import { evaluateHousehold, openAlerts } from "@/lib/services/alerts";
import { setTaskDone } from "@/lib/services/catalog-prefs";
import { createLot, updateLot } from "@/lib/services/lots";
import { loadHouseholdModel } from "@/lib/services/model";
import { createProduct, itemForLink } from "@/lib/services/products";
import { addReceiptLots } from "@/lib/services/receipt";
import { getPlanStock, recomputeTargets } from "@/lib/services/targets";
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

const PAGE = "https://ornek.com/hurma-p-1";

async function setup() {
  const u = await makeUser(db);
  const id = await onboard(db, u.id);
  await recomputeTargets(db, id, { today: TODAY });
  const vague = async () => {
    await addReceiptLots(db, id, u.id, { source: "fis", rows: [{ newItem: { name: "Gurme ürün", category: "Güvenlik" }, quantity: 1, unit: "adet", text: `ORNEK ${crypto.randomUUID()}` }] }, TODAY);
    const rows = await db.select({ lot: schema.lot, item: schema.catalogItem }).from(schema.lot).innerJoin(schema.catalogItem, eq(schema.catalogItem.id, schema.lot.catalogItemId)).where(eq(schema.lot.householdId, id));
    return rows.filter((r) => r.item.name === "Gurme ürün");
  };
  const itemOf = async (itemId: string) => (await db.select().from(schema.catalogItem).where(eq(schema.catalogItem.id, itemId)))[0];
  return { u, id, vague, itemOf };
}

describe("itemForLink", () => {
  it("yalnızca bu kaydın kullandığı belirsiz kalem düzeltilir, başka kayıt da kullanıyorsa yeni kalem açılır", async () => {
    const { id, vague, itemOf } = await setup();
    const [one] = await vague();
    const input = { name: "Hurma ezmesi", category: "Gıda" as const, unit: "adet", lotId: one.lot.id };
    expect(await itemForLink(db, id, input)).toBe(one.item.id);
    expect(await itemOf(one.item.id)).toMatchObject({ name: "Hurma ezmesi", category: "Gıda", dateTypeDefault: "TETT" });
    // Aynı adla ikinci kez: aynı kalem
    expect(await itemForLink(db, id, { ...input, lotId: null })).toBe(one.item.id);

    await vague();
    const shared = await vague();
    expect(shared).toHaveLength(2);
    const other = await itemForLink(db, id, { ...input, name: "İncir ezmesi", lotId: shared[0].lot.id });
    expect(other).not.toBe(shared[0].item.id);
    expect((await itemOf(shared[0].item.id)).name).toBe("Gurme ürün");
  });

  it("başka hanenin kaydı ve genel kalem değişmez", async () => {
    const a = await setup();
    const b = await setup();
    const [theirs] = await b.vague();
    await itemForLink(db, a.id, { name: "Hurma ezmesi", category: "Gıda", unit: "adet", lotId: theirs.lot.id });
    expect((await b.itemOf(theirs.item.id)).name).toBe("Gurme ürün");
    const salt = await catalogId(db, "tuz");
    const lot = await createLot(db, a.id, a.u.id, { catalogItemId: salt, quantity: 1, unit: "adet" });
    expect(await itemForLink(db, a.id, { name: "Kaya tuzu", category: "Gıda", unit: "adet", lotId: lot.id })).not.toBe(salt);
  });
});

describe("bağlantıdan açılan ürün", () => {
  it("aynı sayfa ikinci kez ürün açmaz, bilgiyi yeniler; paket kalorisi gıda kaleminde sayılır", async () => {
    const { u, id } = await setup();
    const itemId = await catalogId(db, "protein-konservesi");
    const fields = { catalogItemId: itemId, name: "Örnek ton", packSize: 150, packUnit: "g", url: PAGE };
    const first = await createProduct(db, id, { ...fields, kcalPerPack: 100 });
    const again = await createProduct(db, id, { ...fields, kcalPerPack: 290 });
    expect(again).toMatchObject({ id: first.id, kcalPerPack: 290, url: PAGE });
    await expect(createProduct(db, id, { ...fields, url: "javascript:alert(1)" })).rejects.toThrow();

    const lot = await createLot(db, id, u.id, { catalogItemId: itemId, quantity: 2, unit: "kutu" });
    await updateLot(db, id, u.id, lot.id, { productId: again.id });
    const model = await loadHouseholdModel(db, id);
    const stock = await getPlanStock(db, model, model.plans.find((p) => !p.evacuation)!, TODAY);
    expect(stock.lines.find((l) => l.slug === "protein-konservesi")!.current).toBe(580);
  });
});

describe("görev işareti", () => {
  it("yapılan görev planda tamam sayılır, uyarısı kapanır, envantere kayıt açılmaz; geri alınınca döner", async () => {
    const { id } = await setup();
    const task = await catalogId(db, "gorev-ana-vanalar");
    const state = async () => {
      const model = await loadHouseholdModel(db, id);
      const stock = await getPlanStock(db, model, model.plans.find((p) => !p.evacuation)!, TODAY);
      await evaluateHousehold(db, id, { today: TODAY });
      return { gap: stock.lines.find((l) => l.slug === "gorev-ana-vanalar")!.gap, alerts: (await openAlerts(db, id)).filter((a) => a.title.includes("ana vana")).length };
    };
    const before = await state();
    expect(before.gap).toBe(1);
    await setTaskDone(db, id, task, TODAY);
    expect(await state()).toEqual({ gap: 0, alerts: 0 });
    expect(await db.select().from(schema.lot).where(eq(schema.lot.householdId, id))).toHaveLength(0);
    await setTaskDone(db, id, task, null);
    expect(await state()).toEqual(before);
    await expect(setTaskDone(db, id, await catalogId(db, "tuz"), TODAY)).rejects.toThrow("görev değil");
  });
});
