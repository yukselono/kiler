/**
 * Kural kaydı ve senaryo uç durumları: vejetaryen kaydırma, acil çanta, kesinti türetme, pişirme yokluğu,
 * bebek modülü, katsayı üstüne yazımları, paket yuvarlama, cihazlar, determinizm.
 */
import { describe, expect, it } from "vitest";
import { computeTargets, DEFAULT_PARAMS, inPlanScope, RULES } from "@/lib/engine";
import type { PersonInput } from "@/lib/engine/types";
import { ADULT_A, ADULT_B, BABY, bySlug, CATALOG, fixtureInput, PEOPLE, target } from "./fixtures";

const REQUIRED_RULE_KEYS = [
  "water.drinking", "water.hygiene", "water.purification_tablets", "water.filter", "water.bleach", "water.boil_gas",
  "food.ready", "food.protein", "food.canned_legumes", "food.dry", "food.legumes", "food.nocook_carbs", "food.dense",
  "food.breakfast", "food.dried_fruit", "food.oil", "food.sugar", "food.salt",
  "baby.formula", "baby.complementary", "baby.diapers", "baby.wipes", "baby.sleepsack_25", "baby.sleepsack_35",
  "baby.thermometer", "baby.fixed",
  "hygiene.toilet_paper", "hygiene.wet_wipes", "hygiene.cat_litter", "hygiene.garbage_bags", "hygiene.sanitizer", "hygiene.pads",
  "health.masks", "health.regular_meds",
  "cooking.stove", "cooking.gas", "cooking.lighters", "cooking.matches", "cooking.can_opener",
  "safety.co", "safety.extinguisher", "safety.fire_blanket",
  "heating.blankets", "heating.thermal", "heating.wool", "evac.thermal_blanket", "evac.bag",
  "energy.powerbank", "energy.car_charger", "energy.solar", "energy.power_station", "energy.headlamp", "energy.area_lamp",
  "energy.battery_aa", "energy.battery_aaa", "comms.radio",
  "fixed", "fixed.per_person", "fixed.per_adult", "fixed.water_outage", "fixed.power_outage", "fixed.winter",
  "todo", "todo.regular_meds",
];

describe("Kural kaydı", () => {
  it("katalogdaki her rule_key için kural var", () => {
    const missing = CATALOG.filter((i) => i.ruleKey && !RULES[i.ruleKey]).map((i) => `${i.slug}: ${i.ruleKey}`);
    expect(missing).toEqual([]);
  });

  it("istenen tüm kural anahtarları kayıtlı", () => {
    expect(REQUIRED_RULE_KEYS.filter((k) => !RULES[k])).toEqual([]);
  });

  it("her kalem için en fazla bir hedef; miktarlar pozitif, birimler katalogla aynı", () => {
    for (const r of [computeTargets(fixtureInput()), computeTargets(fixtureInput({ plan: { days: 365 } }))]) {
      const slugs = r.targets.map((t) => t.slug);
      expect(new Set(slugs).size).toBe(slugs.length);
      for (const t of r.targets) {
        expect(t.quantity, t.slug).toBeGreaterThan(0);
        expect(t.unit, t.slug).toBe(CATALOG.find((i) => i.slug === t.slug)!.unit);
        expect(t.reason.length, t.slug).toBeGreaterThan(0);
        expect(t.trace.length, t.slug).toBeGreaterThan(0);
      }
    }
  });
});

describe("Determinizm", () => {
  it("aynı girdi → aynı çıktı; girdi değiştirilmez", () => {
    const input = fixtureInput({ plan: { days: 90 } });
    const snapshot = JSON.stringify(input);
    const a = computeTargets(input);
    const b = computeTargets(input);
    expect(b).toEqual(a);
    expect(JSON.stringify(input)).toBe(snapshot);
  });

  it("katalog sırası sonucu değiştirmez", () => {
    const a = computeTargets(fixtureInput());
    const b = computeTargets(fixtureInput({ catalog: [...CATALOG].reverse() }));
    expect(b.targets).toEqual(a.targets);
  });
});

describe("Acil çanta planı (3 gün)", () => {
  const r = computeTargets(fixtureInput({ plan: { days: 3, evacuation: true, outages: ["power", "water"] } }));
  const t = bySlug(r);

  it("yalnızca bag|both kapsamlı kalemler", () => {
    for (const x of r.targets) expect(inPlanScope(CATALOG.find((i) => i.slug === x.slug)!, true), x.slug).toBe(true);
    for (const slug of ["kedi-kumu", "hijyen-suyu", "co-dedektoru", "kamp-ocagi", "kamp-ocagi-kartus", "kuru-gida", "kibrit", "gorev-ana-vanalar"]) {
      expect(t[slug], slug).toBeUndefined();
    }
  });

  it("çanta kalemleri", () => {
    expect(t["acil-canta"]).toMatchObject({ quantity: 2, priority: "kritik" }); // yetişkin başı
    expect(t["termal-battaniye"].quantity).toBe(3); // kişi başı
    expect(t["dis-fircasi-macun"].quantity).toBe(3);
    expect(t["su-aritma-tableti"].quantity).toBe(10);
    expect(t["cakmak"].quantity).toBe(1);
    expect(t["konserve-acacagi"].quantity).toBe(1);
    expect(t["icme-suyu"].quantity).toBe(23); // 7,5 × 3 = 22,5 → 23
    expect(t["islak-mendil"].quantity).toBe(36); // evden çıkışta
    expect(t["yun-corap-bere"].quantity).toBe(3); // kış
  });

  it("pişirme yok; çantada olmayan kalemlerin payı dağıtılır, toplam kalori korunur", () => {
    expect(r.summary?.kcalTotal).toBe(14850);
    const kcal = r.targets.filter((x) => x.unit === "kcal").reduce((s, x) => s + x.quantity, 0);
    expect(Math.abs(kcal - 14850)).toBeLessThanOrEqual(3);
    expect(t["hazir-yemek-konservesi"].reason).toContain("Pişirme imkânı yok");
    expect(t["kahvaltilik-sut"]).toBeUndefined();
  });

  it("acil çanta 1 yetişkinle de en az 1", () => {
    const single = computeTargets(fixtureInput({ people: [ADULT_A], plan: { days: 3, evacuation: true } }));
    expect(target(single, "acil-canta").quantity).toBe(1);
  });
});

describe("Kesinti ve ev özellikleri", () => {
  it("hidrofor: elektrik kesintisi su kesintisini de getirir", () => {
    const r = computeTargets(fixtureInput({ household: { hasBoosterPump: true }, plan: { outages: ["power"] } }));
    expect(r.effectiveOutages).toEqual(["power", "water"]);
    expect(target(r, "hijyen-suyu").quantity).toBe(42);
    expect(r.notes[0]).toContain("Hidrofor");
  });

  it("hidrofor yoksa yalnız elektrik kesintisinde su kalemleri yok", () => {
    const r = computeTargets(fixtureInput({ plan: { outages: ["power"] } }));
    expect(r.effectiveOutages).toEqual(["power"]);
    expect(bySlug(r)["hijyen-suyu"]).toBeUndefined();
    expect(bySlug(r)["kedi-kumu"]).toBeUndefined();
  });

  it("doğalgaz kesintisi + kombi → ısınma yok (kışın battaniye)", () => {
    const r = computeTargets(fixtureInput({ plan: { outages: ["gas"] } }));
    expect(target(r, "battaniye-uyku-tulumu")).toMatchObject({ quantity: 2, priority: "kritik" });
    expect(target(r, "battaniye-uyku-tulumu").reason).toContain("doğalgaz kesintisinde kombi çalışmaz");
  });

  it("soba ile ısınmada kesinti ısınmayı kesmez", () => {
    const r = computeTargets(fixtureInput({ household: { heating: "stove" } }));
    expect(bySlug(r)["battaniye-uyku-tulumu"]).toBeUndefined();
  });

  it("yazın ısınma kalemleri yok, içme suyu × 1,5", () => {
    const r = computeTargets(fixtureInput({ today: "2027-07-01" }));
    expect(r.seasons).toEqual(["summer"]);
    expect(bySlug(r)["battaniye-uyku-tulumu"]).toBeUndefined();
    expect(bySlug(r)["bebek-uyku-tulumu-25"]).toBeUndefined();
    expect(target(r, "icme-suyu").quantity).toBe(158); // 7,5 × 1,5 × 14 = 157,5
    expect(target(r, "icme-suyu").reason).toContain("× 1,5 (sıcak hava)");
  });

  it("pişirme yoksa (elektrikli ocak + elektrik kesintisi, kamp ocağı yok): kuru gıda payı dağıtılır", () => {
    const r = computeTargets(fixtureInput({ plan: { campStove: false } }));
    const t = bySlug(r);
    expect(t["kuru-gida"]).toBeUndefined();
    expect(t["kamp-ocagi"]).toBeUndefined();
    expect(t["kamp-ocagi-kartus"]).toBeUndefined();
    expect(t["hazir-yemek-konservesi"].quantity).toBe(Math.round(69300 * 0.4375)); // 0,35 / 0,8
    const kcal = r.targets.filter((x) => x.unit === "kcal").reduce((s, x) => s + x.quantity, 0);
    expect(Math.abs(kcal - 69300)).toBeLessThanOrEqual(3);
    expect(r.notes.some((n) => n.startsWith("Pişirme imkânı yok"))).toBe(true);
    // kamp ocağı yok ama kombi gaz yakıyor → CO yine Kritik (yatak bölgesi 1)
    expect(t["co-dedektoru"]).toMatchObject({ quantity: 1, priority: "kritik" });
  });

  it("kamp ocağı ve kartuşu, asıl ocak çalışıyorsa 'Önemli'", () => {
    const r = computeTargets(fixtureInput({ plan: { outages: ["water"] } }));
    expect(target(r, "kamp-ocagi").priority).toBe("onemli");
    expect(target(r, "kamp-ocagi-kartus").priority).toBe("onemli");
    expect(target(r, "kamp-ocagi-kartus").reason).toMatch(/^Yedek pişirme \(asıl ocak bu senaryoda çalışır\): /);
    // Asıl ocak çalışmıyorsa ikisi de Kritik
    const off = computeTargets(fixtureInput());
    expect(target(off, "kamp-ocagi").priority).toBe("kritik");
    expect(target(off, "kamp-ocagi-kartus").priority).toBe("kritik");
  });

  it("yeniden şarj kaynağı 7 günden kısa planda önerilmez; araç yoksa araç şarj cihazı yok", () => {
    expect(bySlug(computeTargets(fixtureInput({ plan: { days: 3 } })))["gunes-paneli"]).toBeUndefined();
    const noCar = bySlug(computeTargets(fixtureInput({ household: { hasCar: false } })));
    expect(noCar["arac-sarj-cihazi"]).toBeUndefined();
    expect(noCar["gunes-paneli"]).toBeDefined();
  });
});

describe("Vejetaryen kaydırma", () => {
  const veg = (p: PersonInput): PersonInput => ({ ...p, dietFlags: ["Vejetaryen"] });

  it("herkes vejetaryense protein payı yarı yarıya baklagil konservesi ve enerjisi yoğun gıdaya geçer", () => {
    const r = computeTargets(fixtureInput({ people: [veg(ADULT_A), veg(ADULT_B), BABY] }));
    const t = bySlug(r);
    expect(t["protein-konservesi"]).toBeUndefined();
    expect(t["baklagil-konservesi"].quantity).toBe(5198); // 69.300 × 0,075 = 5.197,5
    expect(t["enerji-yogun"].quantity).toBe(12128); // 69.300 × 0,175 = 12.127,5
    expect(t["hazir-yemek-konservesi"].quantity).toBe(24255);
    expect(t["baklagil-konservesi"].reason).toContain("vejetaryen kaydırması");
  });

  it("kısmen vejetaryen: kaydırılan pay vejetaryenlerin kalori oranı kadar", () => {
    // B (1.800 + 400 emzirme) vejetaryen: f = 2.200 / 4.500
    const r = computeTargets(fixtureInput({ people: [ADULT_A, { ...ADULT_B, dietFlags: ["vegetarian"] }, BABY] }));
    const f = 2200 / 4500;
    const moved = 0.15 * f;
    expect(target(r, "protein-konservesi").quantity).toBe(Math.round(69300 * (0.15 - moved)));
    expect(target(r, "baklagil-konservesi").quantity).toBe(Math.round(69300 * (moved / 2)));
    expect(target(r, "enerji-yogun").quantity).toBe(Math.round(69300 * (0.1 + moved / 2)));
  });

  it("vejetaryen yoksa baklagil konservesi önerilmez", () => {
    expect(bySlug(computeTargets(fixtureInput()))["baklagil-konservesi"]).toBeUndefined();
  });
});

describe("Bebek modülü", () => {
  it("mama ile beslenen 3 aylık bebek: mama suyu, Kritik mama (g), paket", () => {
    const formulaBaby: PersonInput = { ...BABY, birthDate: "2026-09-01", infantFeeding: "formula", formulaMlPerDay: 900 };
    const r = computeTargets(fixtureInput({ people: [ADULT_A, { ...ADULT_B, breastfeedingForPersonId: null }, formulaBaby] }));
    // su: 3 + 3 + 0,9 × 1,2 = 7,08 L/gün × 14 = 99,12 → 100
    expect(target(r, "icme-suyu").quantity).toBe(100);
    expect(target(r, "icme-suyu").reason).toContain("mama suyu 1,08 L");
    // mama: 900 ml × 0,15 g/ml × 14 = 1.890 g → 5 kutu (400 g)
    expect(target(r, "bebek-mamasi")).toMatchObject({ quantity: 1890, unit: "g", priority: "kritik", pack: { size: 400, unit: "g", count: 5 } });
    // 3 aylık: 8 bez/gün
    expect(target(r, "bebek-bezi").quantity).toBe(112);
    // emzirme yok → kalori eki yok
    expect(r.summary?.kcalPerDay).toBe(4510);
  });

  it("anne sütü: yedek mama 'Doktora sor' ve not", () => {
    const t = target(computeTargets(fixtureInput()), "bebek-mamasi");
    expect(t).toMatchObject({ quantity: 360, priority: "doktora" }); // 3 gün × 800 ml × 0,15
    expect(t.note).toContain("doktorunuzla");
  });

  it("ek gıda yalnızca 6+ ay ve doktor onayıyla (Önemli)", () => {
    expect(bySlug(computeTargets(fixtureInput()))["ek-gida-kavanoz"]).toBeUndefined();
    const r = computeTargets(fixtureInput({ people: [ADULT_A, ADULT_B, { ...BABY, complementaryFoodApproved: true }] }));
    expect(target(r, "ek-gida-kavanoz")).toMatchObject({ quantity: 28, priority: "onemli" });
    const young = computeTargets(
      fixtureInput({ people: [ADULT_A, ADULT_B, { ...BABY, birthDate: "2026-08-01", complementaryFoodApproved: true }] }),
    );
    expect(bySlug(young)["ek-gida-kavanoz"]).toBeUndefined();
  });

  it("bez kullanan 2,5 yaşında çocuk: 5/gün, uyku tulumu var; 4 yaşında uyku tulumu yok", () => {
    const toddler: PersonInput = { id: "t", nickname: "Çocuk", birthDate: "2024-06-01", sex: "male", usesDiapers: true };
    const r = computeTargets(fixtureInput({ people: [ADULT_A, toddler] }));
    expect(target(r, "bebek-bezi").quantity).toBe(70);
    expect(target(r, "bebek-uyku-tulumu-25").quantity).toBe(1);
    expect(target(r, "pisik-kremi").quantity).toBe(1);
    const older = computeTargets(fixtureInput({ people: [ADULT_A, { ...toddler, birthDate: "2022-11-01" }] }));
    expect(bySlug(older)["bebek-uyku-tulumu-25"]).toBeUndefined();
    expect(target(older, "bebek-bezi").quantity).toBe(70);
  });

  it("bebek ya da bez kullanan yoksa bebek kalemleri yok", () => {
    const r = bySlug(computeTargets(fixtureInput({ people: [ADULT_A, { ...ADULT_B, breastfeedingForPersonId: null }] })));
    for (const slug of ["bebek-bezi", "bebek-islak-mendil", "bebek-mamasi", "pisik-kremi", "biberon-seti", "bebek-uyku-tulumu-25"]) {
      expect(r[slug], slug).toBeUndefined();
    }
  });
});

describe("Kişiye bağlı diğer kalemler", () => {
  it("hamilelik: 3. trimester +450 kcal, ped hedefinden çıkar", () => {
    const pregnant: PersonInput = { id: "h", nickname: "H", birthDate: "1995-05-01", sex: "female", pregnancyDue: "2027-02-01" };
    const r = computeTargets(fixtureInput({ people: [pregnant] }));
    // 31 yaş → 31+ bandı: 1.800; teslime 62 gün → 31. hafta (3. trimester) → +450
    expect(r.summary?.kcalPerDay).toBe(2475); // (1.800 + 450) × 1,1
    expect(bySlug(r)["hijyenik-ped"]).toBeUndefined();
  });

  it("düzenli ilaç: yedek (Doktora sor) ve görev", () => {
    const r = computeTargets(fixtureInput({ people: [{ ...ADULT_A, hasRegularMeds: true }, ADULT_B, BABY] }));
    expect(target(r, "duzenli-ilac-yedegi")).toMatchObject({ quantity: 1, priority: "doktora" });
    expect(target(r, "gorev-ilac-yedek-plani")).toMatchObject({ quantity: 1, unit: "görev" });
    expect(bySlug(computeTargets(fixtureInput()))["duzenli-ilac-yedegi"]).toBeUndefined();
  });

  it("evcil hayvan suyu içme suyuna eklenir; maması ayrı hedef (kedi → kuru kedi maması)", () => {
    const r = computeTargets(
      fixtureInput({ pets: [{ id: "c", name: "Pamuk", species: "kedi", foodGPerDay: 60, waterLPerDay: 0.25 }] }),
    );
    expect(target(r, "icme-suyu").quantity).toBe(109); // (7,5 + 0,25) × 14 = 108,5
    expect(target(r, "icme-suyu").reason).toContain("evcil hayvan (Pamuk) 0,25 L");
    // 60 g × 14 gün = 840 g → 0,9 kg (0,1 kg'a yukarı)
    expect(target(r, "kedi-mamasi-kuru")).toMatchObject({ quantity: 0.9, unit: "kg", priority: "onemli" });
    expect(target(r, "kedi-mamasi-kuru").reason).toContain("Pamuk (kedi) 60 g/gün × 14 gün = 840 g → 0,9 kg");
    expect(r.notes.some((n) => n.includes("katalogda ayrı kalem yok"))).toBe(false);
  });
});

describe("Katsayılar ve 'elle' işareti", () => {
  it("üstüne yazılan katsayı hesabı değiştirir, gerekçe ve izde 'elle' görünür", () => {
    const r = computeTargets(fixtureInput({ params: { water: { adultLPerDay: 4 } } }));
    const t = target(r, "icme-suyu");
    expect(t.quantity).toBe(133); // (4 + 4 + 1 + 0,5) × 14
    expect(t.reason).toContain("yetişkin 4 L (elle)");
    expect(t.trace).toContainEqual({ label: "Yetişkin A: yetişkin", value: 4, unit: "L/gün", param: "water.adultLPerDay", overridden: true });
    const untouched = target(computeTargets(fixtureInput()), "icme-suyu");
    expect(untouched.reason).not.toContain("(elle)");
    expect(untouched.trace.some((s) => s.overridden)).toBe(false);
  });

  it("depolanan su tavanı 30 gün: 30 günlük planda arıtma yok", () => {
    const r = computeTargets(fixtureInput({ plan: { days: 30 }, params: { water: { storedDaysCap: 30 } } }));
    expect(target(r, "icme-suyu").quantity).toBe(225); // 7,5 × 30
    expect(bySlug(r)["su-aritma-tableti"]).toBeUndefined();
  });
});

describe("Paket yuvarlama", () => {
  it("tercih edilen ürün paketi katalog paketinden önce gelir; miktar değişmez", () => {
    const r = computeTargets(
      fixtureInput({
        preferredPacks: {
          "icme-suyu": { size: 19, unit: "L", name: "Damacana 19 L" },
          "hijyen-suyu": { size: 500, unit: "ml" },
          "hazir-yemek-konservesi": { size: 300, unit: "g", name: "Etli fasulye", kcalPerPack: 450 },
          "protein-konservesi": { size: 320, unit: "g", name: "Ton 2×160 g" },
          "kamp-ocagi-kartus": { size: 450, unit: "g", name: "Kartuş 450 g" },
          powerbank: { size: 20000, unit: "mAh" },
        },
      }),
    );
    expect(target(r, "icme-suyu")).toMatchObject({ quantity: 105, pack: { size: 19, unit: "L", count: 6, productName: "Damacana 19 L" } });
    expect(target(r, "hijyen-suyu").pack).toEqual({ size: 500, unit: "ml", count: 84 });
    expect(target(r, "hazir-yemek-konservesi").pack).toEqual({ size: 450, unit: "kcal", count: 54, productName: "Etli fasulye" });
    // Kalorisi girilmemiş ürün: katalog yoğunluğu (160 g = 320 kcal) → 320 g = 640 kcal
    expect(target(r, "protein-konservesi").pack).toEqual({ size: 640, unit: "kcal", count: 17, productName: "Ton 2×160 g" });
    // Kartuş boyutu tercih edilen üründen: 2.450 g / 450 g → 6 kartuş
    expect(target(r, "kamp-ocagi-kartus")).toMatchObject({ quantity: 6, pack: { size: 450, unit: "g", count: 6, productName: "Kartuş 450 g" } });
    // 308 Wh ≈ 83.243 mAh → 5 × 20.000 mAh
    expect(target(r, "powerbank").pack).toEqual({ size: 20000, unit: "mAh", count: 5 });
  });

  it("paket bilgisi olmayan kalemde paket yok", () => {
    expect(target(computeTargets(fixtureInput()), "co-dedektoru").pack).toBeUndefined();
  });
});

describe("Pilli cihazlar", () => {
  it("hanenin cihazları varsayılanların yerine geçer", () => {
    const r = computeTargets(
      fixtureInput({ devices: [{ id: "d1", name: "El feneri", batteryType: "AA", batteryCount: 2, runtimeHours: 10, dailyUseHours: 2 }] }),
    );
    // ⌈14 × 2 / 10⌉ + 1 = 4 set × 2 = 8
    expect(target(r, "pil-aa").quantity).toBe(8);
    expect(bySlug(r)["pil-aaa"]).toBeUndefined();
    expect(r.notes.some((n) => n.includes("varsayılan cihaz"))).toBe(false);
  });

  it("varsayılan cihazlar: AA 28 (alan lambası 2 × 12 + radyo 4), AAA 24 (kafa lambası 2 × 12)", () => {
    const r = computeTargets(fixtureInput());
    expect(target(r, "pil-aa").quantity).toBe(28);
    expect(target(r, "pil-aaa").quantity).toBe(24);
  });
});

describe("Sabit kurallar", () => {
  it("fixed.* koşulları", () => {
    const r = bySlug(computeTargets(fixtureInput()));
    expect(r["su-bidonu"].quantity).toBe(2); // su kesintisi
    expect(r["sarj-kablosu"].quantity).toBe(2); // yetişkin başı
    expect(r["nakit-para"].quantity).toBe(1);
    expect(r["gorev-bulusma-plani"]).toMatchObject({ quantity: 1, unit: "görev" });
    const noWater = bySlug(computeTargets(fixtureInput({ plan: { outages: ["power"] } })));
    expect(noWater["su-bidonu"]).toBeUndefined();
  });

  it("fixed.power_outage ve fixed.winter (katalog dışı kalemle)", () => {
    const extra = [
      { slug: "x-power", name: "X", category: "Enerji", unit: "adet", defaultPriority: "iyi" as const, ruleKey: "fixed.power_outage", defaultQuantity: 3 },
      { slug: "x-winter", name: "Y", category: "Isınma", unit: "adet", defaultPriority: "iyi" as const, ruleKey: "fixed.winter" },
    ];
    const winter = bySlug(computeTargets(fixtureInput({ catalog: [...CATALOG, ...extra] })));
    expect(winter["x-power"].quantity).toBe(3);
    expect(winter["x-winter"].quantity).toBe(1);
    const summerNoPower = bySlug(computeTargets(fixtureInput({ today: "2027-07-01", plan: { outages: ["water"] }, catalog: [...CATALOG, ...extra] })));
    expect(summerNoPower["x-power"]).toBeUndefined();
    expect(summerNoPower["x-winter"]).toBeUndefined();
  });

  it("kural anahtarı olmayan ya da bilinmeyen kalem hedef üretmez", () => {
    const extra = [
      { slug: "x-none", name: "X", category: "Diğer", unit: "adet", defaultPriority: "iyi" as const },
      { slug: "x-unknown", name: "Y", category: "Diğer", unit: "adet", defaultPriority: "iyi" as const, ruleKey: "nope" },
    ];
    const r = bySlug(computeTargets(fixtureInput({ catalog: [...CATALOG, ...extra] })));
    expect(r["x-none"]).toBeUndefined();
    expect(r["x-unknown"]).toBeUndefined();
  });
});

describe("Varsayılan katsayılar SPEC §6 ile uyumlu", () => {
  it("kalori tablosu, su ve bez bantları", () => {
    expect(DEFAULT_PARAMS.water.adultLPerDay).toBe(3);
    expect(DEFAULT_PARAMS.water.storedDaysCap).toBe(14);
    expect(DEFAULT_PARAMS.food.stressMultiplier).toBe(1.1);
    expect(PEOPLE).toHaveLength(3);
  });
});
