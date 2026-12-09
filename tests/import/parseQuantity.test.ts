import { describe, expect, it } from "vitest";
import {
  formatQuantityText,
  guessUnit,
  normalizeUnit,
  parseCount,
  parseQuantity,
  parseTrNumber,
  pickForUnit,
} from "@/lib/import/parseQuantity";

const pick = (text: string, unit: string, pack?: Parameters<typeof pickForUnit>[2]) => {
  const parsed = parseQuantity(text);
  if (!parsed) throw new Error(`parse failed: ${text}`);
  return pickForUnit(parsed, unit, pack);
};

describe("parseTrNumber", () => {
  it("Türkçe ondalık virgül ve binlik nokta", () => {
    expect(parseTrNumber("2,5")).toBe(2.5);
    expect(parseTrNumber("20.000")).toBe(20000);
    expect(parseTrNumber("1.234,5")).toBe(1234.5);
    expect(parseTrNumber("12")).toBe(12);
  });
  it("nokta + 3 haneden farklı yazımlar ondalıktır", () => {
    expect(parseTrNumber("0.5")).toBe(0.5);
    expect(parseTrNumber("1.5")).toBe(1.5);
    expect(parseTrNumber("1,250.50")).toBe(1250.5);
  });
});

describe("parseQuantity", () => {
  it.each([
    ["105 L", 105, "L"],
    ["2,5 L", 2.5, "L"],
    ["10 kg", 10, "kg"],
    ["12 rulo", 12, "rulo"],
    ["1 paket", 1, "paket"],
    ["3", 3, null],
    ["20.000 mAh", 20000, "mAh"],
    ["500 gr", 500, "g"],
    ["1 lt", 1, "L"],
    ["8 tane", 8, "adet"],
    ["3 çift", 3, "çift"],
    ["24'lü", 24, "adet"],
    ["1.250 g", 1250, "g"],
    ["yarım kg", 0.5, "kg"],
    ["1 düzine", 12, "adet"],
  ] as const)("%s → %s %s", (text, value, unit) => {
    const q = parseQuantity(text);
    expect(q).not.toBeNull();
    expect(q!.value).toBe(value);
    expect(q!.unit).toBe(unit);
  });

  it("sayı hücresi", () => {
    expect(parseQuantity(3)).toMatchObject({ value: 3, unit: null, alternatives: [] });
  });

  it("parantez içi alternatif: 6 adet (≈114 L)", () => {
    const q = parseQuantity("6 adet (≈114 L)");
    expect(q).toMatchObject({ value: 6, unit: "adet", approx: false });
    expect(q!.alternatives).toEqual([{ value: 114, unit: "L" }]);
  });

  it("yaklaşık işaretleri", () => {
    expect(parseQuantity("~10 kg")).toMatchObject({ value: 10, unit: "kg", approx: true });
    expect(parseQuantity("yaklaşık 4 kutu")).toMatchObject({ value: 4, unit: "kutu", approx: true });
    expect(parseQuantity("en az 10 L")).toMatchObject({ value: 10, unit: "L", approx: true });
    expect(parseQuantity("10+ adet")).toMatchObject({ value: 10, unit: "adet", approx: true });
    expect(parseQuantity("2-3 paket")).toMatchObject({ value: 3, unit: "paket", approx: true });
  });

  it("çarpım: 2 x 5 L ve 5 L x 6", () => {
    const a = parseQuantity("2 x 5 L");
    expect(a).toMatchObject({ value: 10, unit: "L", pack: { count: 2, size: 5, unit: "L" } });
    expect(a!.alternatives).toContainEqual({ value: 2, unit: "adet" });
    const b = parseQuantity("5 L x 6");
    expect(b).toMatchObject({ value: 30, unit: "L", pack: { count: 6, size: 5, unit: "L" } });
    const c = parseQuantity("2 x 20.000 mAh");
    expect(c).toMatchObject({ value: 40000, unit: "mAh" });
  });

  it("-lik paket boyutu: 6 adet 5 litrelik", () => {
    expect(parseQuantity("6 adet 5 litrelik")).toMatchObject({ value: 30, unit: "L", pack: { count: 6, size: 5, unit: "L" } });
  });

  it("okunamayanlar null döner (metin not olarak kalır)", () => {
    expect(parseQuantity("")).toBeNull();
    expect(parseQuantity(null)).toBeNull();
    expect(parseQuantity(undefined)).toBeNull();
    expect(parseQuantity("yok")).toBeNull();
    expect(parseQuantity("Kişi başı bir takım")).toBeNull();
    expect(parseQuantity("14 gün")).toBeNull();
    expect(parseQuantity("%50")).toBeNull();
  });
});

describe("pickForUnit", () => {
  it("katalog birimindeki alternatifi seçer: icme-suyu (L) → 114 L", () => {
    expect(pick("6 adet (≈114 L)", "L")).toEqual({ value: 114, unit: "L", estimated: false, via: "exact" });
  });
  it("metrik dönüşümler", () => {
    expect(pick("1 L", "ml")).toMatchObject({ value: 1000, unit: "ml", estimated: false });
    expect(pick("500 g", "kg")).toMatchObject({ value: 0.5, unit: "kg", estimated: false });
    expect(pick("2,5 L", "L")).toMatchObject({ value: 2.5 });
  });
  it("mAh → Wh tahmini (3,7 V)", () => {
    expect(pick("2 x 20.000 mAh", "Wh")).toMatchObject({ value: 148, unit: "Wh", estimated: true });
  });
  it("birimsiz sayı katalog birimini alır", () => {
    expect(pick("3", "adet")).toMatchObject({ value: 3, unit: "adet", via: "bare" });
  });
  it("paket boyutuyla tahmin", () => {
    expect(pick("4 paket", "adet", { packSize: 100, packUnit: "adet" })).toMatchObject({ value: 400, estimated: true, via: "pack" });
    expect(pick("2 paket", "rulo", { packSize: 16, packUnit: "rulo" })).toMatchObject({ value: 32, estimated: true });
    expect(pick("2 şişe", "ml", { packSize: 250, packUnit: "ml" })).toMatchObject({ value: 500, estimated: true });
    expect(pick("1 kutu (50 adet)", "adet", { packSize: 50, packUnit: "adet" })).toMatchObject({ value: 50, estimated: false });
  });
  it("kcal: kütleden ya da paket sayısından", () => {
    expect(pick("2 kg", "kcal", { packSize: 1000, packUnit: "g", kcalPerPack: 3500 })).toMatchObject({ value: 7000, estimated: true, via: "kcal" });
    expect(pick("12 adet", "kcal", { packSize: 400, packUnit: "g", kcalPerPack: 400 })).toMatchObject({ value: 4800, estimated: true });
  });
  it("damacana ≈ 19 L", () => {
    expect(pick("6 damacana", "L")).toMatchObject({ value: 114, estimated: true });
  });
  it("çevrilemeyen birim null döner", () => {
    expect(pick("2 adet", "set")).toBeNull();
    expect(pick("105 L", "kcal")).toBeNull();
  });
});

describe("yardımcılar", () => {
  it("parseCount: sipariş adedi", () => {
    expect(parseCount("6 adet")).toBe(6);
    expect(parseCount("2 x 5 L")).toBe(2);
    expect(parseCount("3 paket")).toBe(3);
    expect(parseCount("6 adet (≈114 L)")).toBe(6);
    expect(parseCount("abc")).toBeNull();
  });
  it("formatQuantityText Türkçe biçim", () => {
    expect(formatQuantityText(105, "L")).toBe("105 L");
    expect(formatQuantityText(2.5, "L")).toBe("2,5 L");
    expect(formatQuantityText(69300, "kcal")).toBe("69.300 kcal");
    expect(formatQuantityText(3, null)).toBe("3");
  });
  it("biçimlenen metin yeniden okunabilir", () => {
    for (const [v, u] of [[105, "L"], [2.5, "L"], [69300, "kcal"], [148, "Wh"], [0.5, "kg"], [1250, "g"]] as const) {
      expect(parseQuantity(formatQuantityText(v, u))).toMatchObject({ value: v, unit: u });
    }
  });
  it("normalizeUnit ve guessUnit", () => {
    expect(normalizeUnit("lt")).toBe("L");
    expect(normalizeUnit("Litre")).toBe("L");
    expect(normalizeUnit("gr")).toBe("g");
    expect(normalizeUnit("kilo")).toBe("kg");
    expect(normalizeUnit("mah")).toBe("mAh");
    expect(normalizeUnit("tane")).toBe("adet");
    expect(normalizeUnit("xyz")).toBeNull();
    expect(guessUnit(parseQuantity("2 kg"))).toBe("kg");
    expect(guessUnit(parseQuantity("3 şişe"))).toBe("adet");
    expect(guessUnit(parseQuantity("1 rulo"))).toBe("rulo");
    expect(guessUnit(null)).toBe("adet");
  });
});
