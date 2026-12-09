import { describe, expect, it } from "vitest";
import { parseOffNumber, parseOffQuantity, parseQuantityText } from "@/lib/barcode/quantity";

describe("parseQuantityText (Open Food Facts 'quantity')", () => {
  it.each([
    ["500 g", { packSize: 500, packUnit: "g" }],
    ["500g", { packSize: 500, packUnit: "g" }],
    ["500 gr", { packSize: 500, packUnit: "g" }],
    ["1,5 L", { packSize: 1.5, packUnit: "L" }],
    ["1.5 l", { packSize: 1.5, packUnit: "L" }],
    ["1 lt.", { packSize: 1, packUnit: "L" }],
    ["5 Litre", { packSize: 5, packUnit: "L" }],
    ["33 cl", { packSize: 330, packUnit: "ml" }],
    ["250 ml", { packSize: 250, packUnit: "ml" }],
    ["1 kg", { packSize: 1, packUnit: "kg" }],
    ["1.000 g", { packSize: 1000, packUnit: "g" }],
    ["20.000 mAh", { packSize: 20000, packUnit: "mAh" }],
    ["32 rulo", { packSize: 32, packUnit: "rulo" }],
    ["10 adet", { packSize: 10, packUnit: "adet" }],
    ["500 g ℮", { packSize: 500, packUnit: "g" }],
    ["400 g e", { packSize: 400, packUnit: "g" }],
    ["Net 160 g", { packSize: 160, packUnit: "g" }],
  ])("%s", (text, expected) => {
    expect(parseQuantityText(text)).toEqual(expected);
  });

  it.each([
    ["6 x 1 L", { packSize: 6, packUnit: "L", count: 6, each: 1 }],
    ["6x1,5L", { packSize: 9, packUnit: "L", count: 6, each: 1.5 }],
    ["4x125g", { packSize: 500, packUnit: "g", count: 4, each: 125 }],
    ["4 × 125 g", { packSize: 500, packUnit: "g", count: 4, each: 125 }],
    ["125 g x 4", { packSize: 500, packUnit: "g", count: 4, each: 125 }],
    ["400 g (4 x 100 g)", { packSize: 400, packUnit: "g", count: 4, each: 100 }],
  ])("çoklu paket: %s", (text, expected) => {
    expect(parseQuantityText(text)).toEqual(expected);
  });

  it("ABD birimleri metrik birime çevrilir", () => {
    expect(parseQuantityText("16 oz")).toEqual({ packSize: 453.592, packUnit: "g" });
    expect(parseQuantityText("12 fl oz")).toEqual({ packSize: 354.882, packUnit: "ml" });
  });

  it("okunamayan metin null", () => {
    expect(parseQuantityText("")).toBeNull();
    expect(parseQuantityText(null)).toBeNull();
    expect(parseQuantityText("aile boyu")).toBeNull();
    expect(parseQuantityText("3 parsec")).toBeNull();
  });
});

describe("parseOffQuantity", () => {
  it("metin yoksa product_quantity + product_quantity_unit", () => {
    expect(parseOffQuantity(null, 750, "g")).toEqual({ packSize: 750, packUnit: "g" });
    expect(parseOffQuantity("", "1.5", "kg")).toEqual({ packSize: 1.5, packUnit: "kg" });
    expect(parseOffQuantity("?", 33, "cl")).toEqual({ packSize: 330, packUnit: "ml" });
    expect(parseOffQuantity(null, 0, "g")).toBeNull();
    expect(parseOffQuantity(null, 10, null)).toBeNull();
  });

  it("metin önceliklidir", () => {
    expect(parseOffQuantity("6 x 1 L", 6000, "ml")).toMatchObject({ packSize: 6, packUnit: "L" });
  });
});

describe("parseOffNumber", () => {
  it("ondalık ve binlik ayırıcılar", () => {
    expect(parseOffNumber("1,5")).toBe(1.5);
    expect(parseOffNumber("1.234,5")).toBe(1234.5);
    expect(parseOffNumber("1,234.5")).toBe(1234.5);
    expect(parseOffNumber("1.000")).toBe(1000);
    expect(parseOffNumber("1.000", { unit: "L", factor: 1, decimalUnit: true })).toBe(1);
    expect(parseOffNumber("1.2.3")).toBeNull();
    expect(parseOffNumber("abc")).toBeNull();
  });
});
