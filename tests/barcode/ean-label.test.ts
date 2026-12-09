import { describe, expect, it } from "vitest";
import { barcodeVariants, canonicalEan, isValidGtinChecksum, normalizeEanInput } from "@/lib/barcode/ean";
import { isLabelToken, parseLabelToken } from "@/lib/barcode/label";

describe("EAN/UPC", () => {
  it("elle girişi temizler; 8–14 rakam dışını reddeder", () => {
    expect(normalizeEanInput(" 869 0000-000001 ")).toBe("8690000000001");
    expect(normalizeEanInput("1234567")).toBeNull();
    expect(normalizeEanInput("123456789012345")).toBeNull();
    expect(normalizeEanInput("86900000000O1")).toBeNull();
    expect(normalizeEanInput(null)).toBeNull();
  });

  it("kontrol hanesi (EAN-13, EAN-8, UPC-A, GTIN-14)", () => {
    expect(isValidGtinChecksum("4006381333931")).toBe(true);
    expect(isValidGtinChecksum("4006381333932")).toBe(false);
    expect(isValidGtinChecksum("96385074")).toBe(true);
    expect(isValidGtinChecksum("036000291452")).toBe(true);
    expect(isValidGtinChecksum("10012345678902")).toBe(true);
  });

  it("UPC-A ↔ EAN-13 eşdeğerleri", () => {
    expect(canonicalEan("036000291452")).toBe("0036000291452");
    expect(canonicalEan("00036000291452")).toBe("0036000291452");
    expect(canonicalEan("8690000000001")).toBe("8690000000001");
    expect(barcodeVariants("036000291452").sort()).toEqual(["0036000291452", "036000291452"].sort());
    expect(barcodeVariants("0036000291452").sort()).toEqual(["0036000291452", "036000291452"].sort());
  });
});

describe("konum etiketi (QR)", () => {
  const token = "Ab3_dE-9xYz012345678Qw";
  it("tam adres, yol ya da göreli yoldan belirteci çıkarır", () => {
    expect(parseLabelToken(`https://kiler.example/q/${token}`)).toBe(token);
    expect(parseLabelToken(`http://localhost:3000/q/${token}/`)).toBe(token);
    expect(parseLabelToken(`/q/${token}`)).toBe(token);
    expect(parseLabelToken(`  q/${token}  `)).toBe(token);
  });

  it("etiket olmayan metinler null", () => {
    expect(parseLabelToken("8690000000001")).toBeNull();
    expect(parseLabelToken("https://kiler.example/tur")).toBeNull();
    expect(parseLabelToken("https://kiler.example/q/kisa")).toBeNull();
    expect(parseLabelToken(`https://kiler.example/q/${token}?x=1#y`)).toBe(token);
    expect(parseLabelToken("")).toBeNull();
    expect(isLabelToken(token)).toBe(true);
    expect(isLabelToken("../etc/passwd")).toBe(false);
  });
});
