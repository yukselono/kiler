/** Konuma ve riske göre plan (SPEC §5.23): veri tutarlılığı, düzey, süre, kesinti, çanta ve ürün listesi. */
import { describe, expect, it } from "vitest";
import { PROVINCES } from "@/data/provinces.tr";
import { DISTRICT_RISKS, PROVINCE_RISK_ORDER, PROVINCE_RISKS } from "@/data/risk.tr";
import { computeTargets } from "@/lib/engine";
import { RISK_ITEMS } from "@/lib/engine/risk-items";
import type { PlanInput } from "@/lib/engine/types";
import { COUNTRIES } from "@/lib/risk/countries";
import { districtOptions, type Place, placeRisk, planSuggestion, provinceName, resolveRisks, riskNames, suggestedRisks, waterDays } from "@/lib/risk/plan";
import { type PlanRisks, RISK_KEYS, RISKS } from "@/lib/risk/risks";
import { CATALOG, HOUSEHOLD, PEOPLE, fixtureInput } from "../engine/fixtures";

const tr = (city?: string, district?: string): Place => ({ country: "TR", city, district });
const MID = { floor: "mid" } as const;
const ADULTS = PEOPLE.slice(0, 2).map((p) => ({ ...p, breastfeedingForPersonId: null }));

/** İki yetişkin; süre ve kesintiler öneriden */
function planFor(risks: PlanRisks, place: Place, over: Partial<PlanInput> = {}, household = {}) {
  const s = planSuggestion(risks, place, MID);
  const result = computeTargets(fixtureInput({ people: ADULTS, household, plan: { days: s.days, outages: s.outages, campStove: true, risks: resolveRisks(risks, place), ...over } }));
  return { ...s, result, by: new Map(result.targets.map((t) => [t.slug, t])) };
}

describe("risk verisi", () => {
  it("81 ilin hepsi var, dizgeler tam ve ilçeler kendi illerinde", () => {
    expect(Object.keys(PROVINCE_RISKS).sort()).toEqual(PROVINCES.map((p) => p.name).sort());
    for (const [name, r] of Object.entries(PROVINCE_RISKS)) {
      expect(r.levels, name).toMatch(new RegExp(`^[DOY-]{${PROVINCE_RISK_ORDER.length}}$`));
      expect(r.pga, name).toBeGreaterThan(0.05);
      expect(r.pga, name).toBeLessThan(1);
    }
    expect(Object.entries(DISTRICT_RISKS).map(([n, d]) => [n, Object.keys(d).length])).toEqual([["Ankara", 25], ["İstanbul", 39], ["Hatay", 15]]);
  });

  it("riske özel her kalem katalogda, her katalog risk kalemi tabloda", () => {
    const slugs = new Set(CATALOG.map((c) => c.slug));
    expect(Object.keys(RISK_ITEMS).filter((s) => !slugs.has(s))).toEqual([]);
    expect(CATALOG.filter((c) => c.ruleKey === "risk" && !RISK_ITEMS[c.slug]).map((c) => c.slug)).toEqual([]);
  });
});

describe("konumdan düzey", () => {
  it("önce ilçe, sonra il; ilçe verisi olmayan risk ilden gelir", () => {
    expect(placeRisk("deprem", tr("Ankara", "Çankaya"))).toEqual({ level: "mid", source: "district" });
    expect(placeRisk("deprem", tr("Ankara", "Ayaş"))).toEqual({ level: "low", source: "district" });
    expect(placeRisk("sel", tr("Ankara", "Çankaya"))).toEqual({ level: "high", source: "province" });
    expect(placeRisk("deprem", tr("İstanbul", "Çatalca"))).toEqual({ level: "mid", source: "district" });
    expect(placeRisk("cig", tr("Ankara"))).toEqual({ level: null, source: "province" });
    // Bilinmeyen ilçe ve eski serbest metin kaydı: il
    expect(placeRisk("deprem", tr("Ankara", "Yok"))).toEqual({ level: "mid", source: "province" });
    expect(provinceName(tr("ankara / Çankaya"))).toBe("Ankara");
    expect(districtOptions(tr("Ankara")).slice(0, 2)).toEqual(["Akyurt", "Altındağ"]);
    expect(districtOptions(tr("Bursa"))).toEqual([]);
  });

  it("veri yoksa düşük değil orta sayılır ve hiçbir risk kendiliğinden seçilmez", () => {
    for (const place of [tr(), tr("Atlantis"), { country: "DE", city: "Ankara" }]) {
      expect(placeRisk("deprem", place)).toEqual({ level: "mid", source: "none" });
      expect(suggestedRisks(place)).toEqual({});
    }
  });

  it("savaş hiçbir yerde, tsunami kıyı ilçesi bilinmeden seçili gelmez", () => {
    for (const p of PROVINCES) {
      const s = suggestedRisks(tr(p.name));
      expect(s.savas, p.name).toBeUndefined();
      expect(s.tsunami, p.name).toBeUndefined();
      for (const k of RISK_KEYS) if (RISKS[k].national) expect(s[k], `${p.name} ${k}`).toBeUndefined();
    }
    expect(suggestedRisks(tr("İstanbul", "Kadıköy")).tsunami).toBe("auto");
    expect(suggestedRisks(tr("İstanbul", "Ataşehir")).tsunami).toBeUndefined();
  });
});

describe("süre, kesinti ve çanta", () => {
  it("belgedeki örnekler: Ankara 7, İstanbul ve Hatay 14 gün; ilçe süreyi değiştirir", () => {
    const days = (p: Place) => planSuggestion(suggestedRisks(p), p, MID).days;
    expect([days(tr("Ankara")), days(tr("İstanbul")), days(tr("Hatay"))]).toEqual([7, 14, 14]);
    expect([days(tr("Ankara", "Ayaş")), days(tr("İstanbul", "Kadıköy")), days(tr("İstanbul", "Çatalca")), days(tr("Hatay", "Arsuz"))]).toEqual([7, 14, 7, 14]);
  });

  it("riskler toplanmaz, en uzun süre alınır; salgın önerisi 14 günü aşmaz", () => {
    const s = planSuggestion({ siber: "auto", salgin: "auto", savas: "low" }, tr("Ankara"), MID);
    expect(s).toMatchObject({ days: 14, causes: ["salgin"], outages: ["power", "gas", "comms"], bag: false });
    expect(planSuggestion({ salgin: "high" }, tr("Ankara"), MID)).toMatchObject({ days: 14, outages: [] });
    expect(planSuggestion({ ev_yangini: "auto" }, tr("Ankara"), MID)).toMatchObject({ days: 3, causes: [] });
  });

  it("çıkış çantası: yüksek depremde evet, orta depremde hayır; selde yalnızca zemin katta", () => {
    const bag = (p: Place, floor: "ground" | "mid" = "mid") => planSuggestion(suggestedRisks(p), p, { floor }).bag;
    expect(bag(tr("Ankara"))).toBe(false);
    expect(bag(tr("Ankara"), "ground")).toBe(true);
    expect(bag(tr("İstanbul"))).toBe(true);
    // Konum bilinmiyorsa genel plan çantayla gelir
    expect(bag(tr())).toBe(true);
    expect(bag({ country: "DE" })).toBe(true);
  });

  it("Türkiye dışında ülkenin resmî süresi taban olur", () => {
    const days = (country: string, risks: PlanRisks = {}) => planSuggestion(risks, { country }, MID).days;
    expect([days("DE"), days("SE"), days("DK"), days("XX")]).toEqual([10, 7, 3, 3]);
    expect(days("DK", { salgin: "auto" })).toBe(14);
    expect(days("DE", { siber: "auto" })).toBe(10);
    expect(new Set(COUNTRIES.map((c) => c.code)).size).toBe(COUNTRIES.length);
  });

  it("su yalnızca suyu kesen riskin süresi kadar hesaplanır", () => {
    const place = tr("Ankara");
    const wd = (risks: PlanRisks, days: number, pump = false, outages: ("power" | "water")[] = []) => waterDays(resolveRisks(risks, place), days, { hasBoosterPump: pump }, outages);
    expect(wd({ salgin: "auto" }, 14)).toBe(3);
    expect(wd({ salgin: "auto", su_kesintisi: "auto" }, 14)).toBe(5);
    // Hidroforlu binada elektrik kesilince su da kesilir
    expect(wd({ salgin: "auto", siber: "auto" }, 14)).toBe(3);
    expect(wd({ salgin: "auto", siber: "auto" }, 14, true)).toBe(5);
    // Süreyi suyu kesen risk belirliyorsa ya da kesintiyi hane işaretlediyse bütün süre
    expect(wd({ deprem: "high" }, 14)).toBe(14);
    expect(wd({ deprem: "high" }, 30)).toBe(30);
    expect(wd({ salgin: "auto" }, 14, false, ["water"])).toBe(14);
  });
});

describe("ürün listesi", () => {
  it("risk seçilmemiş plan değişmez: riske özel kalem yok, maske ve düdük eskisi gibi", () => {
    const plain = computeTargets(fixtureInput());
    const nulled = computeTargets(fixtureInput({ plan: { risks: null } }));
    expect(nulled).toEqual(plain);
    const slugs = plain.targets.map((t) => t.slug);
    expect(slugs).toEqual(expect.arrayContaining(["duduk", "ffp2-maske", "is-eldiveni"]));
    expect(slugs.filter((s) => CATALOG.find((c) => c.slug === s)?.ruleKey === "risk")).toEqual([]);
  });

  it("Ankara'da siber saldırı ve salgın: maske ve nakit kritik, deprem ürünleri ve 14 günlük su yok", () => {
    const { by, result } = planFor({ siber: "auto", salgin: "auto", savas: "low" }, tr("Ankara"));
    expect(by.get("ffp2-maske")).toMatchObject({ quantity: 28, priority: "kritik" });
    expect(by.get("ffp2-maske")!.reason).toContain("Salgın (orta): solunumla bulaşmayı azaltır.");
    expect(by.get("el-dezenfektani")).toMatchObject({ quantity: 500, priority: "kritik" });
    expect(by.get("nakit-para")).toMatchObject({ quantity: 1, priority: "kritik" });
    expect(by.get("telefon-listesi")!.priority).toBe("kritik");
    expect(by.get("gorev-cevrimdisi-harita")).toMatchObject({ quantity: 1, unit: "görev" });
    for (const slug of ["duduk", "is-eldiveni", "cadir-branda", "lastik-cizme", "gorev-siginak", "hijyen-suyu", "kedi-kumu"]) expect(by.has(slug), slug).toBe(false);
    // 2 yetişkin × 3 L × 3 gün
    expect(by.get("icme-suyu")!.quantity).toBe(18);
    expect(by.get("icme-suyu")!.reason).toContain("riskler suyu daha uzun kesmez; plan 14 gün");
    expect(result.notes.some((n) => n.startsWith("Su 3 günlük hesaplandı"))).toBe(true);
    // Gıda bütün süre için
    expect(result.summary!.kcalTotal).toBe(Math.round(result.summary!.kcalPerDay * 14));
  });

  it("aynı ürün iki riskte: miktarın ve önceliğin büyüğü alınır, toplanmaz", () => {
    const { by } = planFor({ deprem: "high", salgin: "mid" }, tr("İstanbul"));
    expect(by.get("ffp2-maske")).toMatchObject({ quantity: 28, priority: "kritik" });
    const quake = planFor({ deprem: "high" }, tr("İstanbul")).by;
    expect(quake.get("ffp2-maske")).toMatchObject({ quantity: 10, priority: "onemli" });
    expect(quake.get("battaniye-uyku-tulumu")).toMatchObject({ quantity: 2, priority: "kritik" });
    expect(quake.get("su-aritma-tableti")!.quantity).toBe(84);
    expect(quake.has("cadir-branda")).toBe(true);
    expect(planFor({ deprem: "mid" }, tr("Ankara")).by.has("cadir-branda")).toBe(false);
  });

  it("düşük düzey yalnızca süreyi etkiler; araçsız eve araç kalemi önerilmez", () => {
    const low = planFor({ savas: "low" }, tr("Ankara"));
    expect(low.days).toBe(7);
    expect(low.by.has("gorev-siginak")).toBe(false);
    expect(planFor({ savas: "mid" }, tr("Ankara")).by.has("gorev-yarim-depo")).toBe(HOUSEHOLD.hasCar);
    expect(planFor({ savas: "mid" }, tr("Ankara"), {}, { hasCar: false }).by.has("gorev-yarim-depo")).toBe(false);
  });

  it("yüksek sıcak riskinde su çarpanı kışın da uygulanır, yazla birlikte iki kez uygulanmaz", () => {
    const winter = planFor({ sicak: "high" }, tr("Adana"), { days: 5 });
    expect(winter.by.get("icme-suyu")!.quantity).toBe(45);
    expect(winter.result.notes).toContain("Aşırı sıcak riski yüksek: içme suyu × 1,5 (sıcak hava).");
    expect(planFor({ sicak: "high" }, tr("Adana"), { days: 5, seasonMode: "both" }).by.get("icme-suyu")!.quantity).toBe(45);
  });

  it("riskler yalnızca o risk seçildiği için hanede olmayan bir bölüm açmaz: bebek yoksa bebek kalemi yok", () => {
    const all = Object.fromEntries(RISK_KEYS.map((k) => [k, "high"])) as PlanRisks;
    const { by } = planFor(all, tr("Ankara"));
    const bebek = [...by.keys()].filter((s) => CATALOG.find((c) => c.slug === s)?.category === "Bebek");
    expect(bebek).toEqual([]);
  });

  it("risk adları cümlede kısa ve virgülü karışmadan yazılır", () => {
    expect(riskNames(["soguk", "siber", "salgin"])).toBe("Aşırı soğuk, siber saldırı ve salgın");
    expect(riskNames(["sel"])).toBe("Sel");
  });

  it("çanta planı riskten etkilenmez", () => {
    const bag = { days: 3, evacuation: true, outages: ["power", "water", "gas", "comms"] as PlanInput["outages"] };
    const risks = resolveRisks({ salgin: "high" }, tr("Ankara"));
    expect(computeTargets(fixtureInput({ plan: { ...bag, risks } })).targets).toEqual(computeTargets(fixtureInput({ plan: bag })).targets);
  });
});
