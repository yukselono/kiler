/**
 * Bütçeyle tamamlama: saf planlayıcı (lib/plan/budget.ts) + fiyat çözümleme ve listeye ekleme (PGlite).
 */
import type { PGlite } from "@electric-sql/pglite";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";
import { DEFAULT_PARAMS } from "@/lib/engine/params";
import { addMonth, type BudgetLine, costPerDay, parseMoneyInput, planBudget, unitsNeeded } from "@/lib/plan/budget";
import {
  buyUnitOf,
  getBudgetPlan,
  monthListItems,
  orderLineUnitPrice,
  parseTitleQuantity,
  setMonthlyBudget,
  setPriceEstimate,
} from "@/lib/services/budget";
import { addToList } from "@/lib/services/list";
import { loadHouseholdModel } from "@/lib/services/model";
import { createOrder } from "@/lib/services/orders";
import { recomputeTargets } from "@/lib/services/targets";
import { createImportTestDb, makeHouseholdFixture } from "../import/db";

const weights = DEFAULT_PARAMS.score.weights;
const line = (id: string, over: Partial<BudgetLine> = {}): BudgetLine => ({
  catalogItemId: id,
  name: id,
  priority: "kritik",
  unit: "adet",
  target: 10,
  current: 0,
  gap: 10,
  buyUnitSize: 1,
  buyUnitLabel: "adet",
  unitPrice: 10,
  priceSource: "estimate",
  ...over,
});
const base = { startMonth: "2026-12", days: 14, weights };

describe("planBudget (saf)", () => {
  it("önce Kritik (pahalı olsa da), aynı öncelikte günlük karşılama maliyeti düşük olan; bütçe aşılmaz", () => {
    const plan = planBudget({
      ...base,
      monthlyBudget: 1000,
      lines: [
        line("iyi-ucuz", { priority: "iyi", unitPrice: 1, gap: 5, target: 5 }),
        line("kritik-pahali", { unitPrice: 300, gap: 3, target: 3 }),
        line("kritik-ucuz", { unitPrice: 20, gap: 10, target: 10 }),
        line("onemli", { priority: "onemli", unitPrice: 50, gap: 4, target: 4 }),
      ],
    });
    expect(costPerDay({ unitPrice: 20, buyUnitSize: 1, target: 10 }, 14)).toBeCloseTo(20 / 1.4);
    const [m1, m2] = plan.months;
    expect(m1.month).toBe("2026-12");
    // 200 + 600 = 800; kalan 200 → 4 × 50 önemli; kalan 0 → iyi olur bu ay alınamaz
    expect(m1.purchases.map((p) => [p.catalogItemId, p.units])).toEqual([
      ["kritik-ucuz", 10],
      ["kritik-pahali", 2],
      ["onemli", 4],
    ]);
    expect(m1.total).toBe(1000);
    expect(m1.purchases.find((p) => p.catalogItemId === "kritik-pahali")).toMatchObject({ units: 2, completes: false });
    // İkinci ay: kalan 1 kritik + iyi
    expect(m2.purchases.map((p) => [p.catalogItemId, p.units])).toEqual([
      ["kritik-pahali", 1],
      ["iyi-ucuz", 5],
    ]);
    expect(plan.months).toHaveLength(2);
    expect(plan.complete).toBe(true);
    expect(m1.score).toBeGreaterThan(plan.startScore);
    expect(m2.score).toBe(1);
    expect(m2.criticalScore).toBe(1);
    expect(plan.totalCost).toBe(5 * 1 + 3 * 300 + 10 * 20 + 4 * 50);
  });

  it("ay içinde artan bütçe daha ucuz kalemlere kalır, devretmez", () => {
    const plan = planBudget({
      ...base,
      monthlyBudget: 100,
      lines: [line("a", { unitPrice: 60, gap: 3, target: 3 }), line("b", { priority: "iyi", unitPrice: 30, gap: 1, target: 1 })],
    });
    expect(plan.months.map((m) => m.purchases.map((p) => `${p.catalogItemId}×${p.units}`))).toEqual([["a×1", "b×1"], ["a×1"], ["a×1"]]);
    expect(plan.months.map((m) => m.total)).toEqual([90, 60, 60]);
  });

  it("paket birimi: eksik paketlere yuvarlanır; skor hedef biriminden hesaplanır", () => {
    expect(unitsNeeded(10_000, 2_500)).toBe(4);
    expect(unitsNeeded(10_001, 2_500)).toBe(5);
    expect(unitsNeeded(0, 1)).toBe(0);
    const plan = planBudget({
      ...base,
      monthlyBudget: 500,
      lines: [line("gida", { unit: "kcal", target: 20_000, current: 10_000, gap: 10_000, buyUnitSize: 2_500, buyUnitLabel: "paket", unitPrice: 100 })],
    });
    expect(plan.months[0].purchases[0]).toMatchObject({ units: 4, quantity: 10_000, cost: 400, completes: true });
    expect(plan.startScore).toBe(0.5);
    expect(plan.months[0].score).toBe(1);
  });

  it("fiyatı bilinmeyen ve bütçeyi aşan kalemler ayrı listelenir; Doktora sor planlanmaz; ay sınırı", () => {
    const plan = planBudget({
      ...base,
      monthlyBudget: 50,
      lines: [
        line("fiyatsiz", { unitPrice: null, priceSource: null }),
        line("pahali", { unitPrice: 51 }),
        line("doktor", { priority: "doktora" }),
        line("yavas", { unitPrice: 50, gap: 5, target: 5 }),
      ],
      maxMonths: 3,
    });
    expect(plan.unpriced.map((l) => l.catalogItemId)).toEqual(["fiyatsiz"]);
    expect(plan.overBudget.map((l) => l.catalogItemId)).toEqual(["pahali"]);
    expect(plan.months).toHaveLength(3);
    expect(plan.truncated).toBe(true);
    expect(plan.complete).toBe(false);
    expect(plan.months.flatMap((m) => m.purchases).some((p) => p.catalogItemId === "doktor")).toBe(false);
  });

  it("bütçe 0 ya da eksik yoksa ay yok", () => {
    expect(planBudget({ ...base, monthlyBudget: 0, lines: [line("a")] }).months).toEqual([]);
    expect(planBudget({ ...base, monthlyBudget: 100, lines: [line("a", { gap: 0, current: 10 })] })).toMatchObject({ months: [], complete: true, startScore: 1 });
  });

  it("ay ekleme ve tutar girişi", () => {
    expect(addMonth("2026-12", 1)).toBe("2027-01");
    expect(addMonth("2026-01", 23)).toBe("2027-12");
    expect(parseMoneyInput("2.500")).toBe(2500);
    expect(parseMoneyInput("1.250,50")).toBe(1250.5);
    expect(parseMoneyInput("99,9")).toBe(99.9);
    expect(parseMoneyInput("12.5")).toBe(12.5);
    expect(parseMoneyInput("₺ 300")).toBe(300);
    expect(parseMoneyInput(" ")).toBeNull();
    expect(parseMoneyInput("abc")).toBeNaN();
    expect(parseMoneyInput("-5")).toBeNaN();
  });
});

describe("sipariş fiyatından birim fiyat", () => {
  it("başlıktaki miktar", () => {
    expect(parseTitleQuantity("İçme suyu (12 L)")).toEqual({ quantity: 12, unit: "L" });
    expect(parseTitleQuantity("Kuru gıda (3 paket)")).toEqual({ quantity: 3, unit: "paket" });
    expect(parseTitleQuantity("Bulgur (1,5 kg)")).toEqual({ quantity: 1.5, unit: "kg" });
    expect(parseTitleQuantity("Pil AA 4'lü")).toBeNull();
  });

  it("birime çevirir: litre, gram → kg, paket, adet", () => {
    const one = buyUnitOf("L", null);
    expect(one).toEqual({ size: 1, label: "L", isPack: false });
    expect(orderLineUnitPrice({ title: "İçme suyu (12 L)", quantity: 1, amount: 60 }, "L", one)).toBe(5);
    const pack = buyUnitOf("kg", { size: 2, unit: "kg", count: 3 });
    expect(pack.label).toBe("paket (2 kg)");
    expect(orderLineUnitPrice({ title: "Pirinç (500 g)", quantity: 1, amount: 40 }, "kg", pack)).toBe(160);
    const kcal = buyUnitOf("kcal", { size: 2500, unit: "kcal", count: 4 });
    expect(kcal.label).toBe("paket (≈ 2.500 kcal)");
    expect(orderLineUnitPrice({ title: "Kuru gıda (4 paket)", quantity: 1, amount: 200 }, "kcal", kcal)).toBe(50);
    expect(orderLineUnitPrice({ title: "Kuru gıda (4 paket)", quantity: 1, amount: 200 }, "kcal", buyUnitOf("kcal", null))).toBeNull();
    expect(orderLineUnitPrice({ title: "Pil AA", quantity: 8, amount: 120 }, "adet", buyUnitOf("adet", null))).toBe(15);
    expect(orderLineUnitPrice({ title: "Pil AA", quantity: 8, amount: null }, "adet", buyUnitOf("adet", null))).toBeNull();
  });
});

describe("hane bütçe planı (PGlite)", () => {
  let db: Db;
  let client: PGlite;
  const TODAY = "2026-12-09";
  beforeAll(async () => {
    ({ db, client } = await createImportTestDb());
  });
  afterAll(async () => {
    await client.close();
  });

  async function setup() {
    const ctx = await makeHouseholdFixture(db);
    await db.insert(schema.person).values([
      { householdId: ctx.householdId, nickname: "A", birthDate: "1986-01-01", sex: "male" },
      { householdId: ctx.householdId, nickname: "B", birthDate: "1988-01-01", sex: "female" },
    ]);
    await recomputeTargets(db, ctx.householdId, { today: TODAY });
    const model = await loadHouseholdModel(db, ctx.householdId);
    const water = model.bySlug.get("icme-suyu")!.item.id;
    const battery = model.bySlug.get("pil-aa")!.item.id;
    return { ...ctx, water, battery };
  }

  it("fiyat kaynakları: son sipariş, sonra tahmin; bütçe yoksa plan yok", async () => {
    const ctx = await setup();
    let model = await loadHouseholdModel(db, ctx.householdId);
    const p = model.plans.find((x) => x.id === ctx.planId)!;
    const before = await getBudgetPlan(db, model, p, TODAY);
    expect(before.result).toBeNull();
    expect(before.lines.find((l) => l.catalogItemId === ctx.water)).toMatchObject({ unitPrice: null, priceSource: null });

    await createOrder(db, ctx.householdId, {
      site: "Market",
      orderedOn: "2026-11-01",
      lines: [{ title: "İçme suyu (20 L)", quantity: 1, amount: 100, catalogItemId: ctx.water }],
    });
    await createOrder(db, ctx.householdId, {
      site: "Market",
      orderedOn: "2026-06-01",
      lines: [{ title: "İçme suyu (20 L)", quantity: 1, amount: 40, catalogItemId: ctx.water }],
    });
    await setPriceEstimate(db, ctx.householdId, ctx.water, 99);
    await setPriceEstimate(db, ctx.householdId, ctx.battery, 12.5);
    await setMonthlyBudget(db, ctx.householdId, 2000);
    model = await loadHouseholdModel(db, ctx.householdId);
    const plan = await getBudgetPlan(db, model, p, TODAY);
    const water = plan.lines.find((l) => l.catalogItemId === ctx.water)!;
    // En yeni sipariş: 100 ₺ / 20 L = 5 ₺/L; satın alma birimi paketse paket büyüklüğüyle çarpılır
    expect(water).toMatchObject({ unitPrice: 5 * water.buyUnitSize, priceSource: "order" });
    expect(plan.lines.find((l) => l.catalogItemId === ctx.battery)).toMatchObject({ unitPrice: 12.5, priceSource: "estimate" });
    expect(plan.result!.months[0].month).toBe("2026-12");
    expect(plan.result!.months[0].total).toBeLessThanOrEqual(2000);
    // Yapılacak işler (görevler) bütçe planına ve fiyatsız listesine girmez
    const tasks = model.catalog.filter((c) => c.item.category === "Yapılacak").map((c) => c.item.id);
    expect(plan.result!.unpriced.some((l) => tasks.includes(l.catalogItemId))).toBe(false);
  });

  it("bu ayın alımları listeye eklenir; tekrar eklemek çoğaltmaz", async () => {
    const ctx = await setup();
    await setPriceEstimate(db, ctx.householdId, ctx.water, 5);
    await setMonthlyBudget(db, ctx.householdId, 100);
    const model = await loadHouseholdModel(db, ctx.householdId);
    const p = model.plans.find((x) => x.id === ctx.planId)!;
    const plan = await getBudgetPlan(db, model, p, TODAY);
    const month = plan.result!.months[0];
    expect(month.purchases.map((x) => x.catalogItemId)).toContain(ctx.water);
    const items = monthListItems(month, p.id, plan.stock);
    const first = await addToList(db, ctx.householdId, ctx.userId, items);
    expect(first.added).toBe(items.length);
    const again = await addToList(db, ctx.householdId, ctx.userId, items);
    expect(again).toEqual({ added: 0, updated: 0 });
    const rows = await db
      .select()
      .from(schema.listItem)
      .where(and(eq(schema.listItem.householdId, ctx.householdId), eq(schema.listItem.catalogItemId, ctx.water)));
    expect(rows).toHaveLength(1);
    expect(rows[0].quantity).toBe(month.purchases.find((x) => x.catalogItemId === ctx.water)!.quantity);
  });
});
