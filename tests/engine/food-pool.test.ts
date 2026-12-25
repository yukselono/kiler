/** Gıda havuzu (SPEC §5.4): plan eksikleri ile "kaç gün dayanırız" aynı kaloriyi sayar. */
import { describe, expect, it } from "vitest";
import { computeStock, computeTargets, coverFoodGaps, DEFAULT_PARAMS, type LotInput } from "@/lib/engine";
import { usableFood } from "@/lib/engine/food-pool";
import { CATALOG, fixtureInput, TODAY } from "./fixtures";

const RESULT = computeTargets(fixtureInput());
const kcal = (slug: string, quantity: number, over: Partial<LotInput> = {}): LotInput => ({ id: slug + quantity, slug, quantity, unit: "kcal", status: "active", dateType: "none", ...over });
const run = (lots: LotInput[], over: { cooking?: boolean; fixed?: string[]; evacuation?: boolean } = {}) => {
  const base = { lots, today: TODAY, days: 14, evacuation: over.evacuation ?? false, params: DEFAULT_PARAMS, catalog: CATALOG };
  return coverFoodGaps(computeStock({ ...base, targets: RESULT.targets }), { ...base, cooking: over.cooking ?? true, fixed: new Set(over.fixed) });
};
const isFood = (l: { target: { unit: string }; slug: string }) => l.target.unit === "kcal";
const food = (lines: ReturnType<typeof run>) => lines.filter(isFood);
const TOTAL = food(run([])).reduce((s, l) => s + l.target.quantity, 0);
const READY = "hazir-yemek-konservesi";

describe("gıda havuzu", () => {
  it("toplam gıda plana yetiyorsa hiçbir gıda eksik değil; su ve diğerleri etkilenmez", () => {
    const lines = run([kcal("protein-konservesi", TOTAL)]);
    expect(food(lines).filter((l) => l.gap > 0)).toEqual([]);
    const ready = lines.find((l) => l.slug === READY)!;
    expect(ready).toMatchObject({ current: 0, covered: ready.target.quantity, ratio: 1 });
    expect(lines.find((l) => l.slug === "icme-suyu")!.gap).toBeGreaterThan(0);
  });

  it("yetmiyorsa kalan eksiklerin toplamı, toplam gıdanın eksiğidir", () => {
    const lines = food(run([kcal("protein-konservesi", TOTAL / 2)]));
    const gap = lines.reduce((s, l) => s + l.gap, 0);
    expect(gap).toBeGreaterThanOrEqual(TOTAL / 2 - 1);
    expect(gap).toBeLessThan(TOTAL / 2 + lines.length);
    expect(lines.find((l) => l.slug === READY)!.gap).toBeGreaterThan(0);
  });

  it("fazlası olmayan stok başka kalemi kapatmaz", () => {
    const ready = run([kcal("protein-konservesi", 1000)]).find((l) => l.slug === READY)!;
    expect(ready.covered).toBeUndefined();
    expect(ready.gap).toBe(ready.target.quantity);
  });

  it("pişirme yoksa pişirilecek gıda, acil çantada çantada olmayan gıda sayılmaz", () => {
    const rice = [kcal("kuru-gida", TOTAL * 3)];
    expect(run(rice).find((l) => l.slug === READY)!.gap).toBe(0);
    expect(run(rice, { cooking: false }).find((l) => l.slug === READY)!.covered).toBeUndefined();
    expect(run([kcal("protein-konservesi", TOTAL)], { evacuation: true }).find((l) => l.slug === READY)!.covered).toBeUndefined();
  });

  it("elle girilen hedefi başka gıda kapatmaz", () => {
    const lines = run([kcal("protein-konservesi", TOTAL)], { fixed: [READY] });
    expect(lines.find((l) => l.slug === READY)!.gap).toBeGreaterThan(0);
    expect(food(lines).filter((l) => l.gap > 0 && l.slug !== READY)).toEqual([]);
  });

  it("yağ ve şeker öğün yerine geçmez: toplamın en çok %15'i", () => {
    const oil = { ruleKey: "food.oil", category: "Gıda" };
    const meal = { ruleKey: "food.ready", category: "Gıda" };
    expect(usableFood([{ item: oil, kcal: 40_000 }], true).kcal).toBe(0);
    expect(usableFood([{ item: meal, kcal: 8500 }, { item: oil, kcal: 40_000 }], true)).toMatchObject({ kcal: 10_000, condimentExcess: 38_500 });
    expect(usableFood([{ item: meal, kcal: 8500 }, { item: oil, kcal: 1000 }], true)).toMatchObject({ kcal: 9500, condimentExcess: 0, condimentRatio: 1 });
  });
});
