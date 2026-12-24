/** Plana sayılmayan kayıtlar (SPEC §5.4): bulma, doğru kaleme bağlama, geri alma. */
import type { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";
import { getAutonomy } from "@/lib/services/autonomy";
import { listLots } from "@/lib/services/inventory";
import { addToList, listItems } from "@/lib/services/list";
import { createLot, type LotCreateInput, updateLot } from "@/lib/services/lots";
import { loadHouseholdModel } from "@/lib/services/model";
import { addReceiptLots } from "@/lib/services/receipt";
import { getPlanStock, recomputeTargets } from "@/lib/services/targets";
import { CountTowardError, countLotToward, setSuggestionHidden, uncountedLots } from "@/lib/services/uncounted";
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
  const read = async (evacuation = false) => {
    const model = await loadHouseholdModel(db, id);
    const stock = await getPlanStock(db, model, model.plans.find((p) => p.evacuation === evacuation)!, TODAY);
    return { found: await uncountedLots(db, model, stock, TODAY), line: (slug: string) => stock.lines.find((l) => l.slug === slug)! };
  };
  const add = async (slug: string, over: Omit<LotCreateInput, "catalogItemId">) => createLot(db, id, u.id, { catalogItemId: await catalogId(db, slug), ...over });
  const receipt = (name: string, category: "Hijyen" | "Gıda", quantity: number, unit: string) =>
    addReceiptLots(db, id, u.id, { source: "fis", rows: [{ newItem: { name, category }, quantity, unit, text: name }] }, TODAY);
  return { u, id, read, add, receipt };
}

describe("gıda günü", () => {
  it("fişten “100 adet” giren eski kayıt günleri şişirmez; en çok sayılan kayıtlar sırayla gelir", async () => {
    const { id, add } = await setup();
    const crackers = await add("kuru-gida", { quantity: 100, unit: "adet", note: "Fiş (Migros): KRAKER 100'LÜ" });
    const rice = await add("kuru-gida", { quantity: 2, unit: "paket", note: "Fiş: BALDO PİRİNÇ 1KG" });
    const model = await loadHouseholdModel(db, id);
    const food = (await getAutonomy(db, model, TODAY))[0].result.resources.find((r) => r.key === "food")!;
    expect(food.stock).toBe(7690);
    expect(food.top?.map((t) => [t.lotId, t.amount])).toEqual([
      [rice.id, 7000],
      [crackers.id, 690],
    ]);
  });
});

describe("plana sayılmayan kayıtlar", () => {
  it("fişten açılan “Kedi kumu” kalemi bulunur, bağlanınca hedefe sayılır, listeden düşer ve adı kalır", async () => {
    const { u, id, read, receipt } = await setup();
    await receipt("Kedi kumu", "Hijyen", 10, "kg");
    const target = await catalogId(db, "kedi-kumu");
    await addToList(db, id, u.id, [{ catalogItemId: target, quantity: 10, unit: "kg" }]);
    const before = await read();
    expect(before.line("kedi-kumu").current).toBe(0);
    expect(before.found).toMatchObject([{ reason: "item", title: "Kedi kumu", itemId: target, quantity: 10 }]);

    const lotId = before.found[0].lotId;
    const res = await countLotToward(db, id, u.id, lotId, target);
    expect(res.settled).toHaveLength(1);
    expect((await listItems(db, id)).filter((l) => l.catalogItemId === target && !l.checked)).toEqual([]);
    const after = await read();
    expect(after.line("kedi-kumu").current).toBe(10);
    expect(after.found).toEqual([]);
    expect((await listLots(db, id, TODAY))[0].title).toBe("Kedi kumu");

    await updateLot(db, id, u.id, lotId, res.prev);
    expect((await read()).line("kedi-kumu").current).toBe(0);
  });

  it("litreyle girilen kedi kumu sessizce kaybolmaz: kg sorulur, girilince sayılır", async () => {
    const { u, id, read, add } = await setup();
    const l = await add("kedi-kumu", { quantity: 10, unit: "L" });
    const { found } = await read();
    expect(found).toMatchObject([{ reason: "unit", lotId: l.id, askUnit: "kg" }]);
    await updateLot(db, id, u.id, l.id, { quantity: 8.5, unit: found[0].askUnit });
    const after = await read();
    expect(after.line("kedi-kumu").current).toBe(8.5);
    expect(after.found).toEqual([]);
  });

  it("markalı ad da bulunur; başka ürün, doğru yerdeki kayıt ve çanta dışındaki stok önerilmez", async () => {
    const { read, add, receipt } = await setup();
    await receipt("Ever Clean kedi kumu", "Hijyen", 1, "paket");
    await receipt("Bulaşık deterjanı", "Hijyen", 1, "adet");
    await receipt("Kağıt havlu", "Hijyen", 2, "adet");
    await receipt("Mercimek çorbası", "Gıda", 2, "paket");
    await add("cop-poseti", { quantity: 1, unit: "adet" });
    await add("kuru-gida", { quantity: 1, unit: "kg" });
    expect((await read()).found.map((f) => f.title)).toEqual(["Ever Clean kedi kumu"]);
    expect((await read(true)).found).toEqual([]);
  });

  it("gizlenen öneri bir daha çıkmaz, geri alınabilir; kaydın sürümü değişmez, başka hane gizleyemez", async () => {
    const { id, read, receipt } = await setup();
    await receipt("Kedi kumu", "Hijyen", 10, "kg");
    const [s] = (await read()).found;
    const lotRow = async () => (await db.select().from(schema.lot).where(eq(schema.lot.id, s.lotId)))[0];
    const { version, updatedAt } = await lotRow();
    await setSuggestionHidden(db, id, s.lotId, s.itemId, true);
    await setSuggestionHidden(db, id, s.lotId, s.itemId, true);
    expect((await read()).found).toEqual([]);
    expect(await lotRow()).toMatchObject({ version, updatedAt, notItemIds: [s.itemId] });
    const other = await setup();
    await expect(setSuggestionHidden(db, other.id, s.lotId, s.itemId, false)).rejects.toBeInstanceOf(CountTowardError);
    await setSuggestionHidden(db, id, s.lotId, s.itemId, false);
    expect((await read()).found).toHaveLength(1);
  });

  it("başka hanenin kaydı ve kalemi reddedilir", async () => {
    const a = await setup();
    const b = await setup();
    const l = await a.add("sabun", { quantity: 1, unit: "adet" });
    await expect(countLotToward(db, b.id, b.u.id, l.id, await catalogId(db, "kedi-kumu"))).rejects.toBeInstanceOf(CountTowardError);
    await b.receipt("Özel sabun", "Hijyen", 1, "adet");
    const [own] = await db.select().from(schema.catalogItem).where(eq(schema.catalogItem.householdId, b.id));
    await expect(countLotToward(db, a.id, a.u.id, l.id, own.id)).rejects.toBeInstanceOf(CountTowardError);
  });
});
