/** Ürün bağlantısı (SPEC §5.22): yapıştırılan metinden adres ve okunan ürünün forma uygulanması. */
import { describe, expect, it } from "vitest";
import { fillFromLink, type LinkProduct, productUrlFrom } from "@/lib/product-link";

describe("productUrlFrom", () => {
  it("izleme parametrelerini ve parçayı atar, ürünü tanımlayan parametre kalır", () => {
    expect(productUrlFrom("https://www.migros.com.tr/ornek-ezme-285-g-p-1?srsltid=AB_c&utm_source=x#yorumlar")).toBe("https://www.migros.com.tr/ornek-ezme-285-g-p-1");
    expect(productUrlFrom("https://ornek.com.tr/urun?id=42&gclid=1")).toBe("https://ornek.com.tr/urun?id=42");
  });
  it("paylaşım metnindeki ve https'siz yazılan adresi bulur", () => {
    expect(productUrlFrom("Şu ürüne bak: https://ty.gl/abc123 çok iyi")).toBe("https://ty.gl/abc123");
    expect(productUrlFrom("  www.migros.com.tr/ornek-p-1 ")).toBe("https://www.migros.com.tr/ornek-p-1");
  });
  it("ürün sayfası olamayacak adresleri kabul etmez", () => {
    for (const t of ["", "hurma ezmesi", "285 g", "javascript:alert(1)", "http://localhost:3000/a", "http://192.168.1.1/a", "http://[::1]/a", "https://a:b@ornek.com/x", "https://ornek.com:8080/x", "http://sunucu.internal/x"]) {
      expect(productUrlFrom(t), t).toBeNull();
    }
  });
  it("aracın sınırını aşan adresin sorgusu atılır, yine uzunsa kabul edilmez", () => {
    expect(productUrlFrom(`https://ornek.com/urun-p-1?filtre=${"a".repeat(300)}`)).toBe("https://ornek.com/urun-p-1");
    expect(productUrlFrom(`https://ornek.com/${"a".repeat(300)}`)).toBeNull();
  });
});

const PASTE: LinkProduct = {
  name: "Hurma ezmesi", brand: "Örnek", units: 1, kind: "kutu", size: 285, sizeUnit: "g", kcalPer100: 287, price: null,
  url: "https://ornek.com/hurma-p-1", category: "Gıda", catalogItemId: null, foundOn: null,
};

describe("fillFromLink", () => {
  it("tek kap: kayıttaki miktar kalır, paket ve paket kalorisi yazılır", () => {
    expect(fillFromLink(PASTE, { quantity: 1, unit: "adet" })).toEqual({ name: "Hurma ezmesi", brand: "Örnek", packSize: 285, packUnit: "g", kcalPerPack: 818, quantity: 1, unit: "adet" });
    expect(fillFromLink(PASTE, null)).toMatchObject({ quantity: 1, unit: "kutu" });
  });
  it("çoklu paket kaplara çevrilir; miktar zaten kap sayısıysa ya da ölçüyle girildiyse kalır", () => {
    const six = { ...PASTE, units: 6, size: 75 };
    expect(fillFromLink(six, null)).toMatchObject({ quantity: 6, unit: "kutu", packSize: 75, kcalPerPack: 215 });
    expect(fillFromLink(six, { quantity: 2, unit: "paket" })).toMatchObject({ quantity: 12, unit: "kutu" });
    expect(fillFromLink(six, { quantity: 24, unit: "adet" })).toMatchObject({ quantity: 24, unit: "adet" });
    expect(fillFromLink(six, { quantity: 450, unit: "g" })).toMatchObject({ quantity: 450, unit: "g" });
  });
  it("boyutu olmayan, sayılan ve kalorisiz ürün", () => {
    const torch = { ...PASTE, category: "Enerji" as const, size: null, sizeUnit: null, kcalPer100: null };
    expect(fillFromLink(torch, null)).toMatchObject({ quantity: 1, unit: "adet", packSize: null, kcalPerPack: null });
    const battery = { ...torch, size: 20, sizeUnit: "adet" as const };
    expect(fillFromLink(battery, { quantity: 1, unit: "paket" })).toMatchObject({ quantity: 20, unit: "adet", packSize: 20 });
    expect(fillFromLink(battery, { quantity: 20, unit: "adet" })).toMatchObject({ quantity: 20, unit: "adet" });
    expect(fillFromLink({ ...PASTE, kcalPer100: 0 }, null).kcalPerPack).toBeNull();
  });
});
