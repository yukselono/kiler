/**
 * "Kaç gün dayanırız?" — örnek hane (SPEC §6.7) ile: 2 yetişkin + emziren anne + 6 aylık bebek, kış, kamp ocağı.
 */
import { describe, expect, it } from "vitest";
import {
  autonomyHeadline,
  autonomyItemKind,
  autonomyNeeds,
  computeAutonomy,
  effectiveOutages,
  floorDays,
  primaryCookingWorks,
} from "@/lib/engine/autonomy";
import { DEFAULT_PARAMS, mergeParams } from "@/lib/engine/params";
import type { LotInput } from "@/lib/engine/types";
import { CATALOG, fixtureInput, HOUSEHOLD, TODAY } from "./fixtures";

let n = 0;
function lot(slug: string, quantity: number, unit: string, extra: Partial<LotInput> = {}): LotInput {
  n += 1;
  return { id: `lot-${n}`, slug, quantity, unit, status: "active", dateType: "none", ...extra };
}

const LOTS: LotInput[] = [
  lot("icme-suyu", 42, "L", { dateType: "TETT", expiresOn: "2027-06-30" }),
  lot("icme-suyu", 10, "L", { dateType: "STT", expiresOn: "2026-11-01" }), // tarihi geçmiş: sayılmaz
  lot("hazir-yemek-konservesi", 50, "adet", { dateType: "TETT", expiresOn: "2028-01-31" }), // 50 × 400 kcal
  lot("kuru-gida", 2000, "g", { dateType: "TETT", expiresOn: "2027-12-31" }), // 2 kg × 3.500 kcal/kg
  lot("kamp-ocagi-kartus", 4, "adet", { dateType: "SKT", expiresOn: "2030-01-01" }), // 4 × 227 g
  lot("powerbank", 20000, "mAh"), // 74 Wh etiket
  lot("pil-aa", 2, "paket", { dateType: "SKT", expiresOn: "2031-01-01" }), // 2 × 4 = 8
  lot("pil-aaa", 12, "adet", { dateType: "SKT", expiresOn: "2031-01-01" }),
  lot("icme-suyu", 100, "L", { status: "consumed" }), // tüketilmiş: sayılmaz
];

const input = fixtureInput();
const needs = autonomyNeeds(input);
const run = (opts: { outages?: ("power" | "water" | "gas" | "comms")[]; evacuation?: boolean; campStove?: boolean; lots?: LotInput[]; planDays?: number } = {}) =>
  computeAutonomy({
    needs,
    scenario: { outages: opts.outages ?? ["power", "water"], evacuation: opts.evacuation ?? false, campStove: opts.campStove ?? true },
    lots: opts.lots ?? LOTS,
    catalog: CATALOG,
    today: TODAY,
    params: DEFAULT_PARAMS,
    planDays: opts.planDays,
  });

describe("autonomyNeeds: örnek hanenin günlük ihtiyaçları", () => {
  it("su, kalori, gaz, telefon ve pil", () => {
    expect(needs).toMatchObject({
      persons: 3,
      adults: 2,
      drinkingLPerDay: 7.5, // 3 + 3 + 1 (emzirme) + 0,5 (bebek); kış → çarpan 1
      heat: 1,
      hygieneLPerDay: 3, // 2 L × 3 kişi × 0,5
      kcalPerDay: 4950, // (2.300 + 1.800 + 400) × 1,1
      gasGPerDay: 175, // 100 + 25 × 3
      phones: 2,
      phoneWhPerDay: 20,
      devicesAreDefault: true,
    });
    // Varsayılan cihazlar: 2 alan lambası (4 AA, 30 sa, 4 sa/gün) + radyo (2 AA, 40 sa, 2 sa/gün); 2 kafa lambası (3 AAA, 20 sa, 3 sa/gün)
    expect(needs.batteriesPerDay.AA).toBeCloseTo(2 * 4 * 4 / 30 + 2 * 2 / 40, 5);
    expect(needs.batteriesPerDay.AAA).toBeCloseTo(0.9, 5);
  });

  it("yazın içme suyu sıcak hava çarpanıyla", () => {
    const summer = autonomyNeeds(fixtureInput({ today: "2027-07-15" }));
    expect(summer.heat).toBe(1.5);
    expect(summer.drinkingLPerDay).toBe(11.25);
  });

  it("tanımlı cihazlar varsayılanların yerine geçer", () => {
    const own = autonomyNeeds(
      fixtureInput({ devices: [{ id: "d1", name: "Fener", batteryType: "AA", batteryCount: 4, runtimeHours: 10, dailyUseHours: 5 }] }),
    );
    expect(own.batteriesPerDay).toEqual({ AA: 2, AAA: 0 });
    expect(own.devicesAreDefault).toBe(false);
  });
});

describe("computeAutonomy: elektrik + su kesintisi (kamp ocağı, elektrikli ocak)", () => {
  const r = run({ planDays: 14 });
  const res = Object.fromEntries(r.resources.map((x) => [x.key, x]));

  it("su: 42 L ÷ (7,5 + 3) L/gün = 4 gün; tarihi geçmiş ve tüketilmiş lotlar sayılmaz", () => {
    expect(res.water).toMatchObject({ stock: 42, perDay: 10.5, days: 4, applies: true, skipped: 1 });
    expect(res.water.reason).toContain("hijyen 3 L (su kesintisi)");
    expect(res.water.reason).toContain("tarihi geçmiş 1 lot");
  });

  it("gıda: (50 × 400 + 2 × 3.500) kcal ÷ 4.950 = 5,4 gün", () => {
    expect(res.food).toMatchObject({ stock: 27000, perDay: 4950, days: 5.4, applies: true });
  });

  it("pişirme: 4 × 227 g ÷ 175 g/gün = 5,1 gün; elektrikli ocak çalışmaz → gerekli", () => {
    expect(res.cooking).toMatchObject({ stock: 908, perDay: 175, days: 5.1, applies: true });
  });

  it("güç: powerbank 74 Wh × 0,65 ÷ 40 Wh/gün = 1,2 gün; AA 8 ÷ 1,17 = 6,8; AAA 12 ÷ 0,9 = 13,3", () => {
    expect(res.power.applies).toBe(true);
    expect(res.power.days).toBe(1.2);
    expect(res.power.parts?.map((p) => [p.key, p.days])).toEqual([
      ["phones", 1.2],
      ["battery_aa", 6.8],
      ["battery_aaa", 13.3],
    ]);
    expect(res.power.reason).toContain("en kısa: telefon şarjı (powerbank) 1,2 gün");
  });

  it("ilk biten: güç (1,2 gün); plan 14 gün karşılanmıyor", () => {
    expect(r.limiting).toBe("power");
    expect(r.days).toBe(1.2);
    expect(r.meetsPlan).toBe(false);
    expect(r.reason).toBe("Stok yaklaşık 1,2 gün yeter; ilk biten: güç. Plan 14 gün; 12,8 gün eksik.");
  });
});

describe("computeAutonomy: senaryoya göre gerekli kaynaklar", () => {
  it("yalnızca su kesintisi: güç ve (çalışan elektrikli ocakla) pişirme hesaba katılmaz → ilk biten su", () => {
    const r = run({ outages: ["water"] });
    const res = Object.fromEntries(r.resources.map((x) => [x.key, x]));
    expect(res.power.applies).toBe(false);
    expect(res.power.reason).toContain("elektrik kesintisi yok");
    expect(res.cooking.applies).toBe(false);
    expect(res.cooking.reason).toContain("ocağı bu senaryoda çalışır");
    expect(r.limiting).toBe("water");
    expect(r.days).toBe(4);
  });

  it("doğalgaz kesintisi (elektrikli ocak): hijyen suyu eklenmez; ilk biten gıda", () => {
    const r = run({ outages: ["gas"] });
    const water = r.resources.find((x) => x.key === "water")!;
    expect(water).toMatchObject({ perDay: 7.5, days: 5.6 });
    expect(r.limiting).toBe("food");
    expect(r.days).toBe(5.4);
  });

  it("hidrofor: elektrik kesintisi suyu da keser", () => {
    expect(effectiveOutages(["power"], { hasBoosterPump: true })).toEqual(["power", "water"]);
    expect(effectiveOutages(["comms", "power"], { hasBoosterPump: false })).toEqual(["power", "comms"]);
    const pumped = autonomyNeeds(fixtureInput({ household: { ...HOUSEHOLD, hasBoosterPump: true } }));
    const r = computeAutonomy({
      needs: pumped,
      scenario: { outages: ["power"], evacuation: false, campStove: true },
      lots: LOTS,
      catalog: CATALOG,
      today: TODAY,
      params: DEFAULT_PARAMS,
    });
    expect(r.resources.find((x) => x.key === "water")?.perDay).toBe(10.5);
  });

  it("doğalgazlı ocak: yalnızca doğalgaz kesintisinde kamp ocağı gerekli", () => {
    expect(primaryCookingWorks("gas", ["power"])).toBe(true);
    expect(primaryCookingWorks("gas", ["gas"])).toBe(false);
    expect(primaryCookingWorks("induction", ["power"])).toBe(false);
  });

  it("kamp ocağı yoksa pişirme 'gün' kaynağı değildir", () => {
    const r = run({ campStove: false });
    expect(r.resources.find((x) => x.key === "cooking")).toMatchObject({ applies: false });
  });

  it("evden çıkış: yalnızca çantadaki lotlar sayılır; pişirme yok, güç gerekli", () => {
    const bag = [lot("icme-suyu", 9, "L", { status: "in_bag" }), lot("powerbank", 100, "Wh", { status: "in_bag" }), ...LOTS];
    const r = run({ evacuation: true, outages: [], lots: bag, planDays: 3 });
    const res = Object.fromEntries(r.resources.map((x) => [x.key, x]));
    expect(res.water).toMatchObject({ stock: 9, perDay: 7.5, days: 1.2 }); // hijyen eklenmez
    expect(res.food.stock).toBe(0);
    expect(res.cooking.applies).toBe(false);
    expect(res.power).toMatchObject({ applies: true, stock: 65 });
    expect(r.limiting).toBe("food");
    expect(r.days).toBe(0);
  });
});

describe("computeAutonomy: tarih kuralları ve birimler", () => {
  it("TETT'i geçmiş gıda varsayılan olarak sayılmaz; `expiredTett: count` ile sayılır", () => {
    const lots = [lot("hazir-yemek-konservesi", 10, "adet", { dateType: "TETT", expiresOn: "2026-10-31" })];
    const base = { needs, scenario: { outages: [], evacuation: false, campStove: true }, lots, catalog: CATALOG, today: TODAY };
    const missing = computeAutonomy({ ...base, params: DEFAULT_PARAMS });
    expect(missing.resources.find((x) => x.key === "food")?.stock).toBe(0);
    const counted = computeAutonomy({ ...base, params: mergeParams({ stock: { expiredTett: "count" } }) });
    expect(counted.resources.find((x) => x.key === "food")?.stock).toBe(4000);
  });

  it("bugün dolan lot hâlâ sayılır; açılmış lotta açılış süresi uygulanır", () => {
    const lots = [
      lot("icme-suyu", 5, "L", { dateType: "STT", expiresOn: TODAY }),
      lot("icme-suyu", 5, "L", { status: "opened", openedOn: "2026-11-01", useWithinDaysAfterOpen: 3 }),
    ];
    const r = run({ lots });
    expect(r.resources.find((x) => x.key === "water")).toMatchObject({ stock: 5, skipped: 1 });
  });

  it("paket bilgisi olmayan kartuş: varsayılan kartuş (227 g)", () => {
    const r = run({ lots: [lot("kaynatma-gazi", 2, "adet")] });
    expect(r.resources.find((x) => x.key === "cooking")?.stock).toBe(454);
  });

  it("kalorisi bilinmeyen haneye özel gıda sayılmaz ve belirtilir", () => {
    const catalog = [...CATALOG, { slug: "ozel-gida", name: "Ev turşusu", category: "Gıda", unit: "kavanoz", defaultPriority: "iyi" as const }];
    const r = computeAutonomy({
      needs,
      scenario: { outages: [], evacuation: false, campStove: true },
      lots: [lot("ozel-gida", 3, "kavanoz")],
      catalog,
      today: TODAY,
      params: DEFAULT_PARAMS,
    });
    const food = r.resources.find((x) => x.key === "food")!;
    expect(food.stock).toBe(0);
    expect(food.reason).toContain("kalorisi bilinmeyen 1 lot");
  });

  it("kaynak sınıflandırması: kural anahtarı, yoksa kategori", () => {
    expect(autonomyItemKind({ ruleKey: "water.hygiene", category: "Su" })).toBe("water");
    expect(autonomyItemKind({ ruleKey: "food.salt", category: "Gıda" })).toBeNull();
    expect(autonomyItemKind({ ruleKey: "food.protein", category: "Gıda" })).toBe("food");
    expect(autonomyItemKind({ ruleKey: "water.boil_gas", category: "Su" })).toBe("gas");
    expect(autonomyItemKind({ ruleKey: null, category: "Gıda" })).toBe("food");
    expect(autonomyItemKind({ ruleKey: "fixed.water_outage", category: "Su" })).toBeNull();
  });

  it("gün aşağı yuvarlanır, kayan nokta gürültüsü temizlenir", () => {
    expect(floorDays(4.96)).toBe(4.9);
    expect(floorDays(0.3 / 0.1)).toBe(3);
  });

  it("kişi yoksa hesaplanamaz", () => {
    const empty = autonomyNeeds(fixtureInput({ people: [] }));
    const r = computeAutonomy({
      needs: empty,
      scenario: { outages: ["power"], evacuation: false, campStove: true },
      lots: LOTS,
      catalog: CATALOG,
      today: TODAY,
      params: DEFAULT_PARAMS,
    });
    expect(r.limiting).toBeNull();
    expect(r.reason).toContain("Hesaplanamadı");
    expect(autonomyHeadline({ resources: [], limiting: null, days: null })).toContain("Hesaplanamadı");
  });
});
