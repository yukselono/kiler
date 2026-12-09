/**
 * SPEC §15.1 öneri motoru kabul testleri (AC-ENG-01 … AC-ENG-05).
 */
import { describe, expect, it } from "vitest";
import { applyOverrides, clearOverride, computeTargets, resetOverride } from "@/lib/engine";
import type { Outage, PersonInput } from "@/lib/engine/types";
import { bySlug, CATALOG, fixtureInput, PEOPLE, target, TODAY } from "./fixtures";

describe("AC-ENG-01: örnek hane (SPEC §6.7) — 14 gün, elektrik + su kesintisi, kış, kamp ocağı", () => {
  const result = computeTargets(fixtureInput());

  it("plan bağlamı: kış, elektrik + su, plan sonu", () => {
    expect(result.seasons).toEqual(["winter"]);
    expect(result.effectiveOutages).toEqual(["power", "water"]);
    expect(result.planEnd).toBe("2026-12-15");
  });

  it("içme + yemek suyu: (3 + 3 + 1 + 0,5) × 14 = 105 L (21 × 5 L)", () => {
    const t = target(result, "icme-suyu");
    expect(t).toMatchObject({ quantity: 105, unit: "L", priority: "kritik" });
    expect(t.pack).toEqual({ size: 5, unit: "L", count: 21 });
    expect(t.reason).toBe(
      "3 kişi: yetişkin 3 L + yetişkin 3 L + emzirme ek 1 L + bebek 0,5 L = 7,5 L/gün × 14 gün = 105 L",
    );
    expect(t.trace.at(-1)).toEqual({ label: "Hedef", value: 105, unit: "L" });
  });

  it("hijyen suyu (depolanan): 2 × 3 × 14 × 0,5 = 42 L", () => {
    expect(target(result, "hijyen-suyu")).toMatchObject({ quantity: 42, unit: "L" });
  });

  it("kalori: (2.300 + 1.800 + 400) × 1,10 × 14 = 69.300 kcal", () => {
    expect(result.summary).toEqual({ kcalPerDay: 4950, kcalTotal: 69300, drinkingLPerDay: 7.5 });
    const food = result.targets.filter((t) => t.unit === "kcal");
    expect(food.reduce((sum, t) => sum + t.quantity, 0)).toBe(69300);
    expect(target(result, "hazir-yemek-konservesi").quantity).toBe(24255); // %35
    expect(target(result, "protein-konservesi").quantity).toBe(10395); // %15
    expect(target(result, "kuru-gida").quantity).toBe(13860); // %20 (kamp ocağı var → pişirme var)
    expect(target(result, "hazir-yemek-konservesi").reason).toContain(
      "Yetişkin A 2.300 + Yetişkin B 1.800 + emzirme ek 400 = 4.500 kcal/gün × 1,1 (stres/soğuk payı) × 14 gün = 69.300 kcal",
    );
  });

  it("gaz: (100 + 25 × 3) × 14 = 2.450 g → 11 kartuş (227 g)", () => {
    const t = target(result, "kamp-ocagi-kartus");
    expect(t).toMatchObject({ quantity: 11, unit: "adet", priority: "kritik" });
    expect(t.pack).toEqual({ size: 227, unit: "g", count: 11 });
    expect(t.reason).toBe("(100 + 25 × 3) × 14 = 2.450 g → 11 kartuş (227 g).");
  });

  it("bebek bezi 7 × 14 = 98, bebek ıslak mendili 12 × 14 = 168", () => {
    expect(target(result, "bebek-bezi")).toMatchObject({ quantity: 98, unit: "adet", priority: "kritik" });
    expect(target(result, "bebek-islak-mendil")).toMatchObject({ quantity: 168, unit: "adet" });
  });

  it("tuvalet kâğıdı 0,3 × 3 × 14 = 12,6 → 13 rulo; kedi kumu 0,25 × 3 × 14 = 10,5 kg", () => {
    expect(target(result, "tuvalet-kagidi")).toMatchObject({ quantity: 13, unit: "rulo" });
    expect(target(result, "tuvalet-kagidi").reason).toContain("12,6 → 13 rulo");
    expect(target(result, "kedi-kumu")).toMatchObject({ quantity: 10.5, unit: "kg" });
    expect(target(result, "kedi-kumu").reason).toContain("10,5 kg");
  });

  it("powerbank: 2 × 5 × 20 / 0,65 ≈ 308 Wh (≈ 83.000 mAh) + araç şarj cihazı", () => {
    const t = target(result, "powerbank");
    expect(t).toMatchObject({ quantity: 308, unit: "Wh", priority: "kritik" });
    expect(t.reason).toContain("83.000 mAh");
    expect(target(result, "arac-sarj-cihazi")).toMatchObject({ quantity: 1, priority: "onemli" });
  });

  it("CO dedektörü: gazlı kamp ocağı var → 2 adet, Kritik", () => {
    expect(target(result, "co-dedektoru")).toMatchObject({ quantity: 2, priority: "kritik" });
  });

  it("bebek uyku tulumu: kış → 2,5 TOG + 3,5 TOG (birer adet) + oda termometresi", () => {
    expect(target(result, "bebek-uyku-tulumu-25").quantity).toBe(1);
    expect(target(result, "bebek-uyku-tulumu-35").quantity).toBe(1);
    expect(target(result, "oda-termometresi").quantity).toBe(1);
  });

  it("hedefler önceliğe göre sıralı (Kritik → Önemli → İyi olur → Doktora sor)", () => {
    const order = ["kritik", "onemli", "iyi", "doktora"];
    const ranks = result.targets.map((t) => order.indexOf(t.priority));
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
    expect(result.targets[0].slug).toBe("icme-suyu"); // Kritik, kategori "Su" önce
  });
});

describe("AC-ENG-02: aynı hane, 365 günlük plan", () => {
  const result = computeTargets(fixtureInput({ plan: { days: 365 } }));

  it("365 günlük otomatik plan yazı da kapsar", () => {
    expect(result.seasons).toEqual(["winter", "summer"]);
    expect(result.summary?.drinkingLPerDay).toBe(11.25); // 7,5 × 1,5
  });

  it("depolanan içme suyu 14 günle sınırlı: 7,5 L/gün × 1,5 (yaz) × 14 gün = 157,5 → 158 L", () => {
    const t = target(result, "icme-suyu");
    expect(t.quantity).toBe(Math.ceil(7.5 * 1.5 * 14));
    expect(t.trace).toContainEqual({ label: "Depolanan gün (tavan)", value: 14, unit: "gün", param: "water.storedDaysCap" });
    expect(t.reason).toContain("14 gün (depolanan su tavanı; plan 365 gün)");
  });

  it("sıcak hava çarpanı 1 iken 365 günde de tam 105 L", () => {
    const r = computeTargets(fixtureInput({ plan: { days: 365 }, params: { water: { heatMultiplier: 1 } } }));
    expect(target(r, "icme-suyu").quantity).toBe(105);
  });

  it("aynı mevsim kapsamında 14 ve 365 günlük plan aynı depolanan suyu verir", () => {
    const both14 = computeTargets(fixtureInput({ plan: { days: 14, seasonMode: "both" } }));
    expect(target(both14, "icme-suyu").quantity).toBe(target(result, "icme-suyu").quantity);
    expect(target(result, "hijyen-suyu").quantity).toBe(42);
  });

  it("arıtma kalemleri: kalan 351 gün × 11,25 L = 3.948,75 L", () => {
    expect(target(result, "su-aritma-tableti").quantity).toBe(3949); // 1 tablet/L
    expect(target(result, "su-filtresi").quantity).toBe(1);
    expect(target(result, "kokusuz-camasir-suyu")).toMatchObject({ quantity: 395, unit: "ml" }); // 0,1 ml/L
    expect(target(result, "kaynatma-gazi")).toMatchObject({ quantity: 174, pack: { size: 227, unit: "g", count: 174 } }); // 10 g/L
    expect(result.notes.some((n) => n.includes("kalan 351 gün için arıtma"))).toBe(true);
  });

  it("14 günlük planda arıtma kalemi yok", () => {
    const short = bySlug(computeTargets(fixtureInput()));
    for (const slug of ["su-aritma-tableti", "su-filtresi", "kokusuz-camasir-suyu", "kaynatma-gazi"]) {
      expect(short[slug]).toBeUndefined();
    }
  });

  it("döner kiler takvimi: 12 ay, aylık miktar = hedef / raf ömrü, depolama hacmi", () => {
    const rotation = result.rotation;
    expect(rotation).toBeDefined();
    expect(rotation!.months).toHaveLength(12);
    expect(rotation!.months[0].month).toBe("2026-12");
    expect(rotation!.months[11].month).toBe("2027-11");
    const ready = target(result, "hazir-yemek-konservesi").quantity;
    expect(rotation!.months[0].items).toContainEqual({ slug: "hazir-yemek-konservesi", quantity: Math.round(ready / 24), unit: "kcal" });
    const breakfast = target(result, "kahvaltilik-sut").quantity;
    expect(rotation!.months[5].items).toContainEqual({ slug: "kahvaltilik-sut", quantity: Math.round(breakfast / 6), unit: "kcal" });
    expect(rotation!.months[0].items.find((i) => i.slug === "tuz")).toBeUndefined();
    // su 158 + 42 L + gıda ≈ 1.806.750 kcal / 1.500
    expect(rotation!.storageLitres).toBe(Math.ceil(158 + 42 + 1806754 / 1500));
    expect(rotation!.note).toContain("Döner kiler");
  });

  it("90+ gün payları temel gıdalara kayar; tuz eklenir", () => {
    expect(result.summary?.kcalTotal).toBe(1806750);
    expect(target(result, "kuru-gida").quantity).toBe(Math.round(1806750 * 0.33));
    expect(target(result, "kuru-baklagil").quantity).toBe(Math.round(1806750 * 0.15));
    expect(target(result, "sivi-yag").quantity).toBe(Math.round(1806750 * 0.09));
    expect(target(result, "tuz")).toMatchObject({ quantity: 5 * 2 * 365, unit: "g" });
  });

  it("14 günlük planda döner kiler yok", () => {
    expect(computeTargets(fixtureInput()).rotation).toBeUndefined();
  });
});

describe("AC-ENG-03 (motor yarısı): bebek büyüdükçe bez hedefi düşer", () => {
  it("12 aylık (2027-06-01): 6/gün × 14 = 84", () => {
    const r = computeTargets(fixtureInput({ today: "2027-06-01" }));
    expect(target(r, "bebek-bezi").quantity).toBe(84);
    expect(target(r, "bebek-bezi").reason).toContain("6/gün (12–24 ay)");
  });

  it("6 ay eşiği: 8/gün → 7/gün (112 → 98)", () => {
    expect(target(computeTargets(fixtureInput({ today: "2026-11-30" })), "bebek-bezi").quantity).toBe(112);
    expect(target(computeTargets(fixtureInput({ today: TODAY })), "bebek-bezi").quantity).toBe(98);
  });

  it("12 ayda emzirme ek kalorisi biter (ek su devam eder)", () => {
    const r = computeTargets(fixtureInput({ today: "2027-06-01" }));
    expect(r.summary?.kcalPerDay).toBe(4510); // (2.300 + 1.800) × 1,1
    expect(target(r, "icme-suyu").reason).toContain("emzirme ek 1 L");
  });
});

describe("AC-ENG-04: elle değiştirilen hedef korunur, sıfırla ile hesaplanana döner", () => {
  const stored = [{ slug: "icme-suyu", isOverride: true, overrideQuantity: 120, overrideNote: "Damacana alındı" }];
  const child: PersonInput = { id: "p-c", nickname: "Çocuk", birthDate: "2018-03-01", sex: "male" };

  it("düzeltme uygulanır, hesaplanan değer ayrıca taşınır", () => {
    const effective = applyOverrides(computeTargets(fixtureInput()).targets, stored);
    const water = effective.find((t) => t.slug === "icme-suyu")!;
    expect(water).toMatchObject({ quantity: 120, isOverride: true, computedQuantity: 105, overrideNote: "Damacana alındı" });
    expect(water.pack).toEqual({ size: 5, unit: "L", count: 24 });
    expect(water.computedPack).toEqual({ size: 5, unit: "L", count: 21 });
    expect(water.reason).toMatch(/^Elle değiştirildi: 120 L \(hesaplanan: 105 L\)/);
    expect(effective.filter((t) => t.isOverride)).toHaveLength(1);
  });

  it("kişi eklenip yeniden hesaplanınca düzeltme korunur; sıfırla yeni hesaplanan değeri verir", () => {
    const recomputed = computeTargets(fixtureInput({ people: [...PEOPLE, child] }));
    expect(target(recomputed, "icme-suyu").quantity).toBe(133); // (7,5 + 2) × 14
    const effective = applyOverrides(recomputed.targets, stored);
    const water = effective.find((t) => t.slug === "icme-suyu")!;
    expect(water).toMatchObject({ quantity: 120, isOverride: true, computedQuantity: 133 });
    expect(effective.find((t) => t.slug === "hijyen-suyu")).toMatchObject({ quantity: 56, isOverride: false }); // 2 × 4 × 14 × 0,5

    const reset = resetOverride(water);
    expect(reset).toMatchObject({ quantity: 133, isOverride: false, computedQuantity: 133 });
    expect(reset.pack).toEqual(target(recomputed, "icme-suyu").pack);
    expect(reset.reason).toBe(target(recomputed, "icme-suyu").reason);
    expect(reset.trace).toEqual(target(recomputed, "icme-suyu").trace);
    expect(reset.overrideNote).toBeUndefined();

    // Sıfırlanan satır kaydedilince sonraki hesaplarda hesaplanan değer gelir
    const again = applyOverrides(recomputed.targets, stored.map(clearOverride));
    expect(again.find((t) => t.slug === "icme-suyu")).toMatchObject({ quantity: 133, isOverride: false });
  });

  it("işaretsiz ya da miktarsız düzeltme yok sayılır", () => {
    const targets = computeTargets(fixtureInput()).targets;
    const effective = applyOverrides(targets, [
      { slug: "icme-suyu", isOverride: false, overrideQuantity: 500 },
      { slug: "hijyen-suyu", isOverride: true, overrideQuantity: null },
    ]);
    expect(effective.find((t) => t.slug === "icme-suyu")).toMatchObject({ quantity: 105, isOverride: false });
    expect(effective.find((t) => t.slug === "hijyen-suyu")).toMatchObject({ quantity: 42, isOverride: false });
  });

  it("motorun hedef üretmediği kalemdeki düzeltme (katalog verilirse) hedef olur", () => {
    const targets = computeTargets(fixtureInput()).targets; // 14 gün: su filtresi önerilmez
    const effective = applyOverrides(targets, [{ slug: "su-filtresi", isOverride: true, overrideQuantity: 1 }], { catalog: CATALOG });
    expect(effective.at(-1)).toMatchObject({ slug: "su-filtresi", quantity: 1, isOverride: true, computedQuantity: 0, unit: "adet" });
    expect(applyOverrides(targets, [{ slug: "su-filtresi", isOverride: true, overrideQuantity: 1 }])).toHaveLength(targets.length);
  });
});

describe("AC-ENG-05: gaz yakılan evde CO dedektörü her senaryoda Kritik", () => {
  const outageSets: Outage[][] = [[], ["power"], ["gas"], ["water"], ["power", "water", "gas", "comms"]];
  const durations = [3, 7, 14, 30, 90, 365];
  const days = ["2026-12-01", "2027-07-15"]; // kış, yaz
  const setups = [
    { name: "kamp ocağı + elektrikli ocak + elektrikli ısınma", household: { cooking: "electric", heating: "electric" }, campStove: true },
    { name: "doğalgazlı ocak, kamp ocağı yok", household: { cooking: "gas", heating: "electric" }, campStove: false },
    { name: "doğalgazlı ocak + kamp ocağı + kombi", household: { cooking: "gas", heating: "combi" }, campStove: true },
  ] as const;

  for (const setup of setups) {
    it(`${setup.name}: tüm kesinti, süre ve mevsimlerde Kritik`, () => {
      for (const outages of outageSets) {
        for (const d of durations) {
          for (const today of days) {
            const r = computeTargets(
              fixtureInput({ today, household: setup.household, plan: { days: d, outages, campStove: setup.campStove } }),
            );
            const co = bySlug(r)["co-dedektoru"];
            expect(co, `${outages.join("+") || "kesintisiz"} / ${d} gün / ${today}`).toBeDefined();
            expect(co.priority).toBe("kritik");
            expect(co.quantity).toBeGreaterThanOrEqual(2); // yatak bölgesi + pişirme alanı
          }
        }
      }
    });
  }

  it("acil çanta planında CO dedektörü yok", () => {
    const r = computeTargets(fixtureInput({ plan: { days: 3, evacuation: true } }));
    expect(bySlug(r)["co-dedektoru"]).toBeUndefined();
  });

  it("ev içinde gaz yakılmıyorsa yatak bölgesi başına 1, 'İyi olur'", () => {
    const r = computeTargets(
      fixtureInput({ household: { cooking: "induction", heating: "electric" }, plan: { campStove: false } }),
    );
    expect(target(r, "co-dedektoru")).toMatchObject({ quantity: 1, priority: "iyi" });
  });

  it("soba ile ısınma: yatak bölgesi + soba (+ pişirme alanı)", () => {
    const r = computeTargets(fixtureInput({ household: { heating: "stove" }, plan: { campStove: false } }));
    expect(target(r, "co-dedektoru")).toMatchObject({ quantity: 2, priority: "kritik" }); // 1 + soba 1
    const r2 = computeTargets(fixtureInput({ household: { heating: "stove" } }));
    expect(target(r2, "co-dedektoru")).toMatchObject({ quantity: 3, priority: "kritik" }); // 1 + pişirme 1 + soba 1
  });
});
