/**
 * Saf yardımcılar: yaş grupları, kalori/emzirme/hamilelik ekleri, su satırları, bez bantları, gıda payları,
 * yuvarlama, birim dönüşümü ve paket yuvarlama.
 */
import { describe, expect, it } from "vitest";
import { ceilInt, convertUnit, DEFAULT_PARAMS, needs, normalizeUnit, packFor, repack, roundKcal, roundUp } from "@/lib/engine";
import type { PersonInput } from "@/lib/engine/types";
import { CATALOG, TODAY } from "./fixtures";

const P = DEFAULT_PARAMS;
const born = (birthDate: string, extra: Partial<PersonInput> = {}): PersonInput => ({
  id: extra.id ?? birthDate,
  nickname: extra.nickname ?? "K",
  birthDate,
  sex: "female",
  ...extra,
});
const item = (slug: string) => CATALOG.find((i) => i.slug === slug)!;

describe("Yaş grupları (bugün 2026-12-01)", () => {
  it.each([
    ["2025-01-01", "infant"], // 23 ay
    ["2024-12-01", "child"], // 24 ay
    ["2014-01-01", "child"], // 12 yaş
    ["2013-12-01", "teen"], // 13 yaş
    ["2008-12-02", "teen"], // 17 yaş (yarın 18)
    ["2008-12-01", "adult"], // 18 yaş
  ] as const)("%s → %s", (birthDate, group) => {
    expect(needs.ageGroup(born(birthDate), TODAY)).toBe(group);
  });
});

describe("Kalori", () => {
  it("bant: alt sınırı yaşa eşit ya da küçük olanların en büyüğü", () => {
    expect(needs.kcalBand(P.food.kcalTable, 18)?.minAge).toBe(14);
    expect(needs.kcalBand(P.food.kcalTable, 19)?.minAge).toBe(19);
    expect(needs.kcalBand(P.food.kcalTable, 75)?.minAge).toBe(60);
    expect(needs.kcalBand(P.food.kcalTable, 1)).toBeNull();
  });

  it("cinsiyet belirtilmemişse ortalama; 24 aydan küçük 0", () => {
    expect(needs.baseKcalPerDay(born("2000-01-01", { sex: "unspecified" }), TODAY, P)).toBe(2200); // (1.900 + 2.500) / 2
    expect(needs.baseKcalPerDay(born("2000-01-01", { sex: "male" }), TODAY, P)).toBe(2500);
    expect(needs.baseKcalPerDay(born("2025-06-01"), TODAY, P)).toBe(0);
    expect(needs.baseKcalPerDay(born("2024-12-01", { sex: "male" }), TODAY, P)).toBe(1000);
  });

  it("emzirme eki: bebek < 6 ay +330, 6–12 ay +400, 12+ ay 0", () => {
    const mother = born("1990-01-01", { breastfeedingForPersonId: "b" });
    const extra = (babyBirth: string) => needs.breastfeedingExtraKcal(mother, [mother, born(babyBirth, { id: "b" })], TODAY, P).kcal;
    expect(extra("2026-06-02")).toBe(330); // 5 ay
    expect(extra("2026-06-01")).toBe(400); // 6 ay
    expect(extra("2025-12-02")).toBe(400); // 11 ay
    expect(extra("2025-12-01")).toBe(0); // 12 ay
    expect(needs.breastfeedingExtraKcal(mother, [mother], TODAY, P).kcal).toBe(0); // bebek bulunamadı
  });

  it("hamilelik: hafta = 40 − doğuma kalan hafta; 14–27 +340, 28+ +450, tarih geçtiyse yok", () => {
    const due = (days: number) => {
      const d = new Date(Date.UTC(2026, 11, 1 + days));
      return born("1995-01-01", { pregnancyDue: d.toISOString().slice(0, 10) });
    };
    expect(needs.gestationalWeek(due(280), TODAY)).toBe(0);
    expect(needs.pregnancyExtraKcal(due(183), TODAY, P).kcal).toBe(0); // 13. hafta
    expect(needs.pregnancyExtraKcal(due(182), TODAY, P).kcal).toBe(340); // 14. hafta
    expect(needs.pregnancyExtraKcal(due(85), TODAY, P).kcal).toBe(340); // 27. hafta
    expect(needs.pregnancyExtraKcal(due(84), TODAY, P).kcal).toBe(450); // 28. hafta
    expect(needs.pregnancyExtraKcal(due(0), TODAY, P).kcal).toBe(450); // doğum günü
    expect(needs.isPregnant(due(-1), TODAY)).toBe(false);
    expect(needs.pregnancyExtraKcal(due(-1), TODAY, P).kcal).toBe(0);
  });

  it("vejetaryen işareti (büyük/küçük harf, Türkçe)", () => {
    expect(needs.isVegetarian({ dietFlags: ["Vejetaryen"] })).toBe(true);
    expect(needs.isVegetarian({ dietFlags: ["glutensiz", "VEGETARIAN"] })).toBe(true);
    expect(needs.isVegetarian({ dietFlags: ["glutensiz"] })).toBe(false);
    expect(needs.isVegetarian({})).toBe(false);
  });
});

describe("İçme suyu satırları", () => {
  const lines = (p: PersonInput) => needs.drinkingWaterLines(p, TODAY, P).map((l) => [l.label, l.value]);

  it("yaşa göre", () => {
    expect(lines(born("1990-01-01"))).toEqual([["yetişkin", 3]]);
    expect(lines(born("2011-01-01"))).toEqual([["genç", 3]]); // 15 yaş
    expect(lines(born("2018-01-01"))).toEqual([["çocuk", 2]]);
    expect(lines(born("2026-03-01"))).toEqual([["bebek", 0.5]]); // 9 ay
  });

  it("6 aydan küçük: anne sütü 0, mama suyu = ml / 1000 × 1,2", () => {
    expect(lines(born("2026-09-01", { infantFeeding: "breast" }))).toEqual([["bebek (anne sütü)", 0]]);
    expect(lines(born("2026-09-01", { infantFeeding: "formula", formulaMlPerDay: 900 }))).toEqual([["mama suyu", 1.08]]);
    expect(lines(born("2026-09-01", { infantFeeding: "formula" }))).toEqual([["mama suyu", 0.96]]); // varsayılan 800 ml
  });

  it("6–24 ay karışık beslenen: bebek suyu + mama suyu; emziren kişiye ek", () => {
    expect(lines(born("2026-03-01", { infantFeeding: "mixed" }))).toEqual([["bebek", 0.5], ["mama suyu", 0.96]]);
    expect(lines(born("1990-01-01", { breastfeedingForPersonId: "x" }))).toEqual([["yetişkin", 3], ["emzirme ek", 1]]);
  });
});

describe("Bez bantları (üst sınır hariç)", () => {
  it.each([
    [0, 10, "0–1 ay"],
    [1, 8, "1–6 ay"],
    [5, 8, "1–6 ay"],
    [6, 7, "6–12 ay"],
    [12, 6, "12–24 ay"],
    [24, 5, "24+ ay"],
    [40, 5, "24+ ay"],
  ])("%i ay → %i/gün (%s)", (months, perDay, label) => {
    const info = needs.diaperBandFor(months, P.hygiene.diaperBands);
    expect(info.perDay).toBe(perDay);
    expect(needs.diaperBandLabel(info)).toBe(label);
  });

  it("bant sırası önemsiz", () => {
    expect(needs.diaperBandFor(6, [...P.hygiene.diaperBands].reverse()).perDay).toBe(7);
  });
});

describe("Gıda payları", () => {
  const sum = (m: Record<string, number>) => Object.values(m).reduce((a, b) => a + b, 0);
  const base = { days: 14, cookingAvailable: true, vegetarianFraction: 0, params: P };

  it("plan süresine göre pay seti", () => {
    expect(needs.shareSetFor(29, P)).toBe("shares");
    expect(needs.shareSetFor(30, P)).toBe("sharesLong");
    expect(needs.shareSetFor(89, P)).toBe("sharesLong");
    expect(needs.shareSetFor(90, P)).toBe("sharesVeryLong");
  });

  it("varsayılan pay setleri toplamı 1", () => {
    for (const days of [14, 45, 365]) expect(sum(needs.computeFoodShares({ ...base, days }).shares)).toBeCloseTo(1, 9);
  });

  it("pişirme yok: kuru gıda ve baklagil 0, toplam korunur", () => {
    const r = needs.computeFoodShares({ ...base, days: 365, cookingAvailable: false });
    expect(r.shares.dry).toBe(0);
    expect(r.shares.legumes).toBe(0);
    expect(sum(r.shares)).toBeCloseTo(1, 9);
    expect(r.shares.ready / r.shares.oil).toBeCloseTo(r.base.ready / r.base.oil, 9);
  });

  it("vejetaryen f = 1: protein → yarı baklagil konservesi, yarı enerjisi yoğun", () => {
    const r = needs.computeFoodShares({ ...base, vegetarianFraction: 1 });
    expect(r.shares.protein).toBe(0);
    expect(r.shares.cannedLegumes).toBe(0.075);
    expect(r.shares.dense).toBe(0.175);
    expect(sum(r.shares)).toBeCloseTo(1, 9);
  });

  it("katalogda olmayan pay dağıtılır", () => {
    const available = new Set(needs.FOOD_SHARE_KEYS.filter((k) => k !== "breakfast"));
    const r = needs.computeFoodShares({ ...base, availableKeys: available });
    expect(r.shares.breakfast).toBe(0);
    expect(sum(r.shares)).toBeCloseTo(1, 9);
    expect(r.adjustments.at(-1)).toContain("kahvaltılık ve süt");
  });
});

describe("Yuvarlama", () => {
  it("adet yukarı, kg 0,1'e yukarı, kcal en yakına; kayan nokta gürültüsü yutulur", () => {
    expect(ceilInt(0.3 * 3 * 14)).toBe(13);
    expect(ceilInt(12.000000000001)).toBe(12);
    expect(roundUp(0.25 * 3 * 14, 0.1)).toBe(10.5);
    expect(roundUp(10.51, 0.1)).toBe(10.6);
    expect(roundKcal(4500 * 1.1 * 14)).toBe(69300);
    expect(roundUp(2 * 5 * 20 / 0.65)).toBe(308);
  });
});

describe("Birim dönüşümü", () => {
  it("eş anlamlı birimler", () => {
    expect(normalizeUnit("LT")).toBe("L");
    expect(normalizeUnit("Gr")).toBe("g");
    expect(normalizeUnit("mah")).toBe("mAh");
    expect(normalizeUnit("Şişe")).toBe("şişe");
    expect(normalizeUnit(" adet ")).toBe("adet");
  });

  it("aynı boyut ve mAh ↔ Wh", () => {
    expect(convertUnit(1500, "ml", "L")).toBe(1.5);
    expect(convertUnit(2, "kg", "g")).toBe(2000);
    expect(convertUnit(20000, "mAh", "Wh")).toBe(74);
    expect(convertUnit(74, "Wh", "mAh")).toBe(20000);
    expect(convertUnit(5, "lt", "L")).toBe(5);
    expect(convertUnit(1, "L", "kg")).toBeNull();
    expect(convertUnit(1, "adet", "L")).toBeNull();
  });
});

describe("Paket yuvarlama", () => {
  it("katalog paketi, tercih edilen paket, birim dönüşümü", () => {
    expect(packFor(105, "L", item("icme-suyu"))).toEqual({ size: 5, unit: "L", count: 21 });
    expect(packFor(105, "L", item("icme-suyu"), { size: 500, unit: "ml", name: "Pet şişe" })).toEqual({
      size: 500,
      unit: "ml",
      count: 210,
      productName: "Pet şişe",
    });
    expect(packFor(308, "Wh", item("powerbank"), { size: 20000, unit: "mAh" })).toEqual({ size: 20000, unit: "mAh", count: 5 });
    expect(packFor(1000, "kcal", item("hazir-yemek-konservesi"))).toEqual({ size: 400, unit: "kcal", count: 3 });
  });

  it("çevrilemeyen tercih edilen paket atlanır; miktar 0 ise paket yok", () => {
    expect(packFor(105, "L", item("icme-suyu"), { size: 2, unit: "kg" })).toEqual({ size: 5, unit: "L", count: 21 });
    expect(packFor(0, "L", item("icme-suyu"))).toBeUndefined();
  });

  it("repack: elle girilen miktara göre yeniden sayar", () => {
    expect(repack(120, "L", { size: 5, unit: "L", count: 21 })).toEqual({ size: 5, unit: "L", count: 24 });
    expect(repack(3, "adet", { size: 227, unit: "g", count: 11 })).toEqual({ size: 227, unit: "g", count: 3 });
  });
});
