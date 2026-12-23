/**
 * Alışveriş listesi akışı (SPEC §5.6): plan eksiği listeye eklenir → mağazaya göre gruplanır → "alındı" işaretlenir →
 * eve gelince "Stoğa ekle" ile lot oluşturulur ve planın stoğu/eksiği güncellenir.
 */
import type { PGlite } from "@electric-sql/pglite";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";
import { gapToListInput } from "@/lib/list-input";
import { createLot } from "@/lib/services/lots";
import { addToList, groupByStore, listItems, listPageRows, restoreBoughtItem } from "@/lib/services/list";
import { loadHouseholdModel, primaryPlan } from "@/lib/services/model";
import { getPlanStock } from "@/lib/services/targets";
import { createImportTestDb } from "../import/db";
import { makeUser } from "../settings/db";
import { catalogId, onboard, TODAY } from "./helpers";

let db: Db;
let client: PGlite;
let householdId: string;
let otherHouseholdId: string;
let userId: string;
let water: string;
let tablets: string;

beforeAll(async () => {
  ({ db, client } = await createImportTestDb());
  const u = await makeUser(db);
  userId = u.id;
  householdId = await onboard(db, u.id, { createBagPlan: false });
  otherHouseholdId = await onboard(db, (await makeUser(db)).id, { name: "Komşu", createBagPlan: false });
  water = await catalogId(db, "icme-suyu");
  tablets = await catalogId(db, "su-aritma-tableti");
}, 60_000);

afterAll(async () => {
  await client?.close();
});

/** "Alındı" işaretleme: toggleListItemAction ile aynı alanlar. */
async function markBought(id: string, checked = true) {
  await db
    .update(schema.listItem)
    .set({ checked, checkedAt: checked ? new Date() : null, checkedBy: checked ? userId : null })
    .where(and(eq(schema.listItem.id, id), eq(schema.listItem.householdId, householdId)));
}

async function waterLine() {
  const model = await loadHouseholdModel(db, householdId);
  const p = primaryPlan(model)!;
  const stock = await getPlanStock(db, model, p, TODAY);
  return { plan: p, line: stock.lines.find((l) => l.catalogItemId === water)! };
}

describe("alışveriş listesi akışı", () => {
  it("plan eksiği listeye eklenir; ad ve mağaza katalogdan gelir; aynı kalem çoğalmaz", async () => {
    const { plan, line } = await waterLine();
    expect(line.gap).toBeGreaterThan(0);
    const input = gapToListInput({ catalogItemId: water, planId: plan.id, gap: line.gap, unit: line.target.unit, pack: line.target.pack });
    expect(await addToList(db, householdId, userId, [input])).toEqual({ added: 1, updated: 0 });

    const [row] = await listItems(db, householdId);
    expect(row).toMatchObject({ catalogItemId: water, planId: plan.id, title: "İçme suyu", store: "Migros", unit: "L", checked: false, createdBy: userId });
    expect(row.quantity).toBeCloseTo(line.gap, 3);

    // Daha küçük miktar: değişmez; daha büyük: güncellenir; yine tek satır
    expect(await addToList(db, householdId, userId, [{ catalogItemId: water, quantity: 1, unit: "L" }])).toEqual({ added: 0, updated: 0 });
    expect(await addToList(db, householdId, userId, [{ catalogItemId: water, quantity: line.gap + 10, unit: "L" }])).toEqual({ added: 0, updated: 1 });
    const rows = await listItems(db, householdId);
    expect(rows).toHaveLength(1);
    expect(rows[0].quantity).toBeCloseTo(line.gap + 10, 3);
  });

  it("elle eklenen kalem ve farklı mağazalar; gruplar alfabetik, “Diğer” sonda", async () => {
    await addToList(db, householdId, userId, [
      { catalogItemId: tablets, quantity: 2, unit: "adet" },
      { catalogItemId: null, title: "Mum", quantity: 6, unit: "adet" },
    ]);
    const groups = groupByStore(await listItems(db, householdId));
    expect(groups.map(([store, rows]) => [store, rows.map((r) => r.title)])).toEqual([
      ["Eczane", ["Su arıtma tableti"]],
      ["Migros", ["İçme suyu"]],
      ["Diğer", ["Mum"]],
    ]);
  });

  it("alındı işaretlenen kalem açık listeden düşer; yeniden eklenince yeni satır açılır", async () => {
    const [w] = (await listItems(db, householdId)).filter((r) => r.catalogItemId === water);
    await markBought(w.id);
    const open = await listItems(db, householdId);
    expect(open.map((r) => r.id)).not.toContain(w.id);
    const all = await listItems(db, householdId, { includeChecked: true });
    expect(all.find((r) => r.id === w.id)).toMatchObject({ checked: true, checkedBy: userId });

    // Alınmış satır güncellenmez: aynı kalem tekrar eklenirse ayrı (işaretsiz) satır olur
    expect(await addToList(db, householdId, userId, [{ catalogItemId: water, quantity: 5, unit: "L" }])).toEqual({ added: 1, updated: 0 });
    const again = (await listItems(db, householdId)).filter((r) => r.catalogItemId === water);
    expect(again).toHaveLength(1);
    expect(again[0].id).not.toBe(w.id);
    await db.delete(schema.listItem).where(eq(schema.listItem.id, again[0].id));

    // Geri alma: işaret kaldırılınca satır tekrar açık listede
    await markBought(w.id, false);
    expect((await listItems(db, householdId)).map((r) => r.id)).toContain(w.id);
    await markBought(w.id);
  });

  it("stoğa ekle: alınan miktar lot olur, planın stoğu artar ve eksik kapanır", async () => {
    const before = (await waterLine()).line;
    const [w] = (await listItems(db, householdId, { includeChecked: true })).filter((r) => r.catalogItemId === water && r.checked);
    const l = await createLot(db, householdId, userId, {
      catalogItemId: w.catalogItemId!,
      quantity: w.quantity,
      unit: w.unit,
      dateType: "TETT",
      expiresOn: "2028-06-30",
      datePrecision: "month",
      acquiredOn: TODAY,
    });
    expect(l).toMatchObject({ householdId, status: "active", quantity: w.quantity, unit: "L", createdBy: userId });

    const after = (await waterLine()).line;
    expect(after.current).toBeCloseTo(before.current + w.quantity, 3);
    expect(after.gap).toBe(0);
    expect(after.ratio).toBe(1);
  });

  it("satırın önceliği plandan gelir: senaryoda yedek olan kamp ocağı katalogda Kritik olsa da Önemli görünür", async () => {
    const stove = await catalogId(db, "kamp-ocagi");
    const gas = await catalogId(db, "kamp-ocagi-kartus");
    const model = await loadHouseholdModel(db, householdId);
    const p = primaryPlan(model)!;
    expect(model.byId.get(stove)!.item.defaultPriority).toBe("kritik");
    // Planın satırı (planId) ve plansız elle eklenen satır: ikisi de ana planın önceliğini alır
    await addToList(db, householdId, userId, [
      { catalogItemId: stove, planId: p.id, quantity: 1, unit: "adet" },
      { catalogItemId: gas, quantity: 2, unit: "adet" },
    ]);
    const prio = async (id: string) => (await listPageRows(db, householdId)).open.find((r) => r.li.catalogItemId === id)?.priority;
    expect(await prio(stove)).toBe("onemli");
    expect(await prio(gas)).toBe("onemli");

    // Hiçbir planda hedefi olmayan kalem: hanenin öncelik tercihi, o da yoksa katalog varsayılanı
    const targeted = new Set((await db.select().from(schema.target)).map((t) => t.catalogItemId));
    const free = model.catalog.find((c) => !targeted.has(c.item.id) && c.item.category !== "Yapılacak" && c.item.defaultPriority !== "kritik")!;
    await addToList(db, householdId, userId, [{ catalogItemId: free.item.id, quantity: 1, unit: free.item.unit }]);
    expect(await prio(free.item.id)).toBe(free.item.defaultPriority);
    await db.insert(schema.catalogPref).values({ householdId, catalogItemId: free.item.id, priority: "kritik" });
    expect(await prio(free.item.id)).toBe("kritik");
  });

  it("başka hanenin listesi görünmez; başka hanenin planına bağlı ekleme reddedilir", async () => {
    expect(await listItems(db, otherHouseholdId, { includeChecked: true })).toEqual([]);
    const [foreignPlan] = await db.select().from(schema.plan).where(eq(schema.plan.householdId, otherHouseholdId));
    await expect(addToList(db, householdId, userId, [{ catalogItemId: water, planId: foreignPlan.id, quantity: 1, unit: "L" }])).rejects.toThrow(
      /Plan bulunamadı/,
    );
  });
});

describe("Silinen alınmış satırı geri alma", () => {
  const bought = { id: "0b8f3c52-6c1d-4f0e-9a55-0d6b1b1f7a10", at: "2026-12-01T10:00:00.000Z" };
  const row = { catalogItemId: null, title: "Kaydırılan", quantity: 2, unit: "adet", store: "Market" };

  it("aynı kimlik ve tarihle alınmış olarak döner; ikinci kez basmak yineleme yapmaz", async () => {
    await restoreBoughtItem(db, householdId, userId, row, bought);
    await restoreBoughtItem(db, householdId, userId, row, bought);
    const rows = await db.select().from(schema.listItem).where(eq(schema.listItem.id, bought.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ householdId, title: "Kaydırılan", quantity: 2, checked: true, store: "Market" });
    expect(rows[0]!.checkedAt?.toISOString()).toBe(bought.at);
  });

  it("başka hanenin planına bağlanamaz", async () => {
    const other = (await db.select().from(schema.plan).where(eq(schema.plan.householdId, otherHouseholdId)))[0]!;
    await expect(
      restoreBoughtItem(db, householdId, userId, { ...row, planId: other.id }, { ...bought, id: "0b8f3c52-6c1d-4f0e-9a55-0d6b1b1f7a11" }),
    ).rejects.toThrow("Plan bulunamadı");
  });
});
