/** Aynı ürünün ayrı kayıtlarını birleştirme, listeyi plana uydurma ve uyarıların stokla yenilenmesi (SPEC §5.4, §5.6). */
import type { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";
import { listActivity } from "@/lib/services/activity";
import { ensureEvaluatedToday, evaluateHousehold, openAlerts } from "@/lib/services/alerts";
import { getAutonomy } from "@/lib/services/autonomy";
import { gapToListInput } from "@/lib/list-input";
import { pickByTitle } from "@/lib/plan/picks";
import { listLots } from "@/lib/services/inventory";
import { addToList, listItems } from "@/lib/services/list";
import { applyListFits, listFits } from "@/lib/services/list-fit";
import { createLot, type LotCreateInput, updateLot } from "@/lib/services/lots";
import { mergeDuplicateLots, undoMerge } from "@/lib/services/merge-lots";
import { loadHouseholdModel } from "@/lib/services/model";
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

async function setup() {
  const u = await makeUser(db);
  const id = await onboard(db, u.id);
  await recomputeTargets(db, id, { today: TODAY });
  const add = async (slug: string, over: Omit<LotCreateInput, "catalogItemId">) => createLot(db, id, u.id, { catalogItemId: await catalogId(db, slug), ...over });
  const model = () => loadHouseholdModel(db, id);
  const home = async () => {
    const m = await model();
    return getPlanStock(db, m, m.plans.find((p) => !p.evacuation)!, TODAY);
  };
  return { u, id, add, model, home };
}

describe("aynı ürünün kayıtları", () => {
  it("tarihi, yeri ve yazısı aynı olanlar birleşir, farklı olanlar kalır; geri alınınca eski hal döner", async () => {
    const { u, id, add } = await setup();
    const tuna = { quantity: 6, unit: "kutu", price: 100, note: "Fiş (Migros): ORNEK TON", dateType: "TETT" as const, expiresOn: "2028-05-01" };
    const first = await add("protein-konservesi", { ...tuna, acquiredOn: "2026-12-02" });
    await add("protein-konservesi", { ...tuna, acquiredOn: "2026-12-01" });
    await add("protein-konservesi", { ...tuna, note: "Fatura (Migros): Örnek  Ton" });
    await add("protein-konservesi", { ...tuna, expiresOn: "2028-06-01" });
    await add("protein-konservesi", { ...tuna, note: "Fiş (Migros): ORNEK SARDALYA" });
    await add("protein-konservesi", { ...tuna, note: "Komşuya söz verildi" });
    await add("protein-konservesi", { ...tuna, status: "opened", openedOn: "2026-12-08" });
    const { locationId } = (await listLots(db, id, TODAY))[0].lot;
    expect(locationId).toBeNull();

    const before = (await listLots(db, id, TODAY)).map((r) => [r.lot.id, r.lot.quantity, r.lot.price]).sort();
    const r = await mergeDuplicateLots(db, id, u.id);
    expect(r).toMatchObject({ products: 1, removed: 2 });
    const rows = await listLots(db, id, TODAY);
    expect(rows).toHaveLength(5);
    expect(rows.find((x) => x.lot.id === first.id)!.lot).toMatchObject({ quantity: 18, price: 300, acquiredOn: "2026-12-01" });
    expect((await mergeDuplicateLots(db, id, u.id)).products).toBe(0);
    const verbs = (await listActivity(db, id, { kind: "guncelleme" })).entries.map((e) => e.verb);
    expect(verbs.sort()).toEqual(["aynı ürünün kaydına eklendi", "aynı ürünün kaydına eklendi", "kayıtları birleştirildi"]);
    expect((await listActivity(db, id, { kind: "tuketim" })).entries).toEqual([]);

    await undoMerge(db, id, u.id, r.prev);
    expect((await listLots(db, id, TODAY)).map((x) => [x.lot.id, x.lot.quantity, x.lot.price]).sort()).toEqual(before);
  });

  it("tarihi boş kayıt en yakın tarihe katılır, geri alınınca yine boş kalır", async () => {
    const { u, id, add } = await setup();
    const tuna = { quantity: 6, unit: "kutu", note: "Fiş (Migros): ORNEK TON", dateType: "TETT" as const };
    const blank = await add("protein-konservesi", tuna);
    const late = await add("protein-konservesi", { ...tuna, expiresOn: "2029-06-30" });
    const soon = await add("protein-konservesi", { ...tuna, expiresOn: "2028-05-31", datePrecision: "month" });
    await add("protein-konservesi", { ...tuna, note: "Fiş (Migros): ORNEK SARDALYA" });
    const rows = async () => Object.fromEntries((await listLots(db, id, TODAY)).map((r) => [r.lot.id, [r.lot.quantity, r.lot.expiresOn]]));
    const before = await rows();
    const r = await mergeDuplicateLots(db, id, u.id);
    expect(r).toMatchObject({ products: 1, removed: 1 });
    const after = await rows();
    expect(after[soon.id]).toEqual([12, "2028-05-31"]);
    expect(after[late.id]).toEqual([6, "2029-06-30"]);
    expect(after[blank.id]).toBeUndefined();
    await undoMerge(db, id, u.id, r.prev);
    expect(await rows()).toEqual(before);
  });

  it("birleştirme gıda gününü değiştirmez; başka hane geri alamaz", async () => {
    const { u, id, add, model } = await setup();
    for (let i = 0; i < 4; i++) await add("hazir-yemek-konservesi", { quantity: 6, unit: "adet", note: "Fiş: ORNEK PİLAKİ 400 G" });
    const kcal = async () => (await getAutonomy(db, await model(), TODAY))[0].result.resources.find((r) => r.key === "food")!.stock;
    const before = await kcal();
    const { prev } = await mergeDuplicateLots(db, id, u.id);
    expect(await kcal()).toBe(before);
    const other = await setup();
    await undoMerge(db, other.id, other.u.id, prev);
    expect(await listLots(db, id, TODAY)).toHaveLength(1);
  });
});

describe("plan, liste ve uyarılar aynı stoğu izler", () => {
  it("başka gıda yetince hazır yemek kritik olmaktan çıkar, liste satırı gereksiz görünür, uyarı kapanır", async () => {
    const { u, id, add, model, home } = await setup();
    const ready = await catalogId(db, "hazir-yemek-konservesi");
    const before = await home();
    const plan = before.plan.id;
    const gap = before.lines.find((l) => l.slug === "hazir-yemek-konservesi")!.gap;
    expect(gap).toBeGreaterThan(0);
    await addToList(db, id, u.id, [
      { catalogItemId: ready, planId: plan, quantity: 60, unit: "paket", note: "≈" },
      { catalogItemId: null, title: "Elle yazılan", quantity: 1, unit: "adet" },
    ]);
    await evaluateHousehold(db, id, { today: TODAY });
    const open = async () =>
      (await db.select().from(schema.alert).where(eq(schema.alert.householdId, id))).filter((a) => a.state === "open" && a.subjectId === `${plan}:hazir-yemek-konservesi`);
    expect(await open()).toHaveLength(1);
    expect(await ensureEvaluatedToday(db, id, TODAY, TODAY)).toBe(false);

    await add("protein-konservesi", { quantity: 200_000, unit: "kcal" });
    const line = (await home()).lines.find((l) => l.slug === "hazir-yemek-konservesi")!;
    expect(line).toMatchObject({ gap: 0, ratio: 1, current: 0 });
    expect(await ensureEvaluatedToday(db, id, TODAY, TODAY)).toBe(true);
    expect(await open()).toHaveLength(0);

    expect((await listFits(db, await model(), TODAY)).map((f) => [f.title, f.needed])).toEqual([["Hazır yemek konservesi (ısıtmadan yenebilir)", 0]]);
    const undo = await applyListFits(db, await model(), TODAY);
    expect((await listItems(db, id)).map((r) => r.title)).toEqual(["Elle yazılan"]);
    expect(undo.removed).toMatchObject([{ catalogItemId: ready, quantity: 60, unit: "paket" }]);
  });

  it("eve stok ekleyince hem ev hem çanta eksiği kapanır, çanta için tek hatırlatma kalır", async () => {
    const { u, id, add, model } = await setup();
    const open = async () => (await openAlerts(db, id)).filter((a) => a.title.includes("İlk yardım çantası")).map((a) => a.title).sort();
    await evaluateHousehold(db, id, { today: TODAY });
    expect(await open()).toEqual(["Çantada kritik eksik: İlk yardım çantası", "Kritik eksik: İlk yardım çantası"].sort());
    const kit = await add("ilk-yardim-cantasi", { quantity: 1, unit: "adet" });
    expect(await ensureEvaluatedToday(db, id, TODAY, TODAY)).toBe(true);
    expect(await open()).toEqual(["Acil çantaya koyun: İlk yardım çantası"]);
    // Evde olan ürün çanta için ayrıca aldırılmaz
    const m = await model();
    const bag = m.plans.find((p) => p.evacuation)!;
    await addToList(db, id, u.id, [{ catalogItemId: kit.catalogItemId, planId: bag.id, quantity: 1, unit: "adet" }]);
    expect((await listFits(db, m, TODAY)).map((f) => f.needed)).toEqual([0]);
    await updateLot(db, id, u.id, kit.id, { status: "in_bag" });
    await ensureEvaluatedToday(db, id, TODAY, TODAY);
    expect(await open()).toEqual([]);
  });

  it("seçilmiş ürünler ile genel satır birlikte eksiği aşmaz", async () => {
    const { u, id, model, home } = await setup();
    const { plan, lines } = await home();
    const l = lines.find((x) => x.slug === "hazir-yemek-konservesi")!;
    const row = { catalogItemId: l.catalogItemId, planId: plan.id };
    const kcal = pickByTitle("Barbunya pilaki 400 g")!.kcal;
    const half = Math.floor(l.gap / 2 / kcal);
    await addToList(db, id, u.id, [
      { ...row, title: "Barbunya pilaki 400 g", quantity: half, unit: "adet" },
      { ...row, title: "Genel satır", quantity: 500, unit: "paket" },
    ]);
    const [generic, ...others] = await listFits(db, await model(), TODAY);
    expect(others).toEqual([]);
    expect(generic.title).toBe("Genel satır");
    expect(generic.needed).toBe(gapToListInput({ ...row, gap: l.gap - half * kcal, unit: "kcal", pack: l.target.pack }).quantity);

    // Ürünler tek başına yetiyorsa genel satır gereksizdir; fazlaysa ürünler de eksiğe iner
    await db.update(schema.listItem).set({ quantity: half * 4 }).where(eq(schema.listItem.title, "Barbunya pilaki 400 g"));
    const fits = await listFits(db, await model(), TODAY);
    expect(Object.fromEntries(fits.map((f) => [f.title, f.needed]))).toEqual({ "Barbunya pilaki 400 g": Math.ceil(l.gap / kcal), "Genel satır": 0 });
  });

  it("eksik azalınca satır eksiğe iner; yeterli ya da az olan satıra dokunulmaz", async () => {
    const { u, id, model, home } = await setup();
    const { plan, lines } = await home();
    const water = lines.find((l) => l.slug === "icme-suyu")!;
    await addToList(db, id, u.id, [{ catalogItemId: water.catalogItemId, planId: plan.id, quantity: water.gap + 50, unit: "L" }]);
    expect((await listFits(db, await model(), TODAY)).map((f) => f.needed)).toEqual([water.gap]);
    const undo = await applyListFits(db, await model(), TODAY);
    expect(undo.changed).toMatchObject([{ quantity: water.gap + 50 }]);
    expect(await listFits(db, await model(), TODAY)).toEqual([]);
  });
});
