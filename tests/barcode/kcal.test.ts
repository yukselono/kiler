import { describe, expect, it } from "vitest";
import { OFF_FIELDS } from "@/lib/barcode/openfoodfacts";
import { kcalPer100, offKcalPerPack, packAmountGramsOrMl } from "@/lib/barcode/kcal";

describe("paket kalorisi (Open Food Facts)", () => {
  it("istekte besin alanları var", () => {
    expect(OFF_FIELDS).toEqual(expect.arrayContaining(["nutriments", "nutrition_data_per", "serving_quantity"]));
  });

  it("paket ölçüsü: g, kg, ml, L; diğerleri null", () => {
    expect(packAmountGramsOrMl(400, "g")).toBe(400);
    expect(packAmountGramsOrMl(1.5, "kg")).toBe(1500);
    expect(packAmountGramsOrMl(1, "L")).toBe(1000);
    expect(packAmountGramsOrMl(330, "ml")).toBe(330);
    expect(packAmountGramsOrMl(6, "adet")).toBeNull();
    expect(packAmountGramsOrMl(null, "g")).toBeNull();
  });

  it("100 g kalorisi: kcal → (100 g verisi) energy-kcal → kJ ÷ 4,184", () => {
    expect(kcalPer100({ "energy-kcal_100g": 350 })).toBe(350);
    expect(kcalPer100({ "energy-kcal_100g": "350" })).toBe(350);
    expect(kcalPer100({ "energy-kcal": 120 }, "100g")).toBe(120);
    expect(kcalPer100({ "energy-kcal": 120 }, "serving")).toBeNull();
    expect(kcalPer100({ "energy-kj_100g": 1464.4 })).toBeCloseTo(350, 6);
    expect(kcalPer100({ energy_100g: 418.4 })).toBeCloseTo(100, 6);
    expect(kcalPer100({})).toBeNull();
  });

  it("paket kalorisi: 1 kg pirinç 350 kcal/100 g → 3.500 kcal", () => {
    expect(offKcalPerPack({ nutriments: { "energy-kcal_100g": 350 }, packSize: 1, packUnit: "kg" })).toBe(3500);
  });

  it("porsiyon verisinden: 120 kcal / 30 g, 500 g paket → 2.000 kcal", () => {
    expect(
      offKcalPerPack({ nutriments: { "energy-kcal_serving": 120 }, servingQuantity: "30", packSize: 500, packUnit: "g" }),
    ).toBe(2000);
  });

  it("hatalı ya da eksik veri: null", () => {
    expect(offKcalPerPack({ nutriments: { "energy-kcal_100g": 0 }, packSize: 500, packUnit: "g" })).toBeNull(); // su
    expect(offKcalPerPack({ nutriments: { "energy-kcal_100g": 3500 }, packSize: 500, packUnit: "g" })).toBeNull(); // kJ yanlış alanda
    expect(offKcalPerPack({ nutriments: { "energy-kcal_100g": 350 }, packSize: 4, packUnit: "adet" })).toBeNull();
    expect(offKcalPerPack({ nutriments: null, packSize: 500, packUnit: "g" })).toBeNull();
    expect(offKcalPerPack({ nutriments: { "energy-kcal_100g": 900 }, packSize: 50, packUnit: "kg" })).toBeNull(); // üst sınır
  });
});
