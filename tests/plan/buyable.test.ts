/** Satın alınmayan kalemler alışveriş listesine ve bütçeye girmez (SPEC §5.6). */
import { describe, expect, it } from "vitest";
import { isBuyable } from "@/lib/catalog/buyable";
import { autoNickname } from "@/lib/person-fields";

describe("isBuyable", () => {
  const item = (slug: string, category = "Para & belge", householdId: string | null = null) => ({ slug, category, householdId });

  it("yapılacak işler, hekime danışılacaklar ve evde hazırlanan genel kalemler satın alınmaz", () => {
    expect(isBuyable(item("gorev-ana-vanalar", "Yapılacak"), "onemli")).toBe(false);
    expect(isBuyable(item("ates-dusurucu", "Sağlık"), "doktora")).toBe(false);
    for (const slug of ["nakit-para", "belge-kopyalari", "telefon-listesi"]) expect(isBuyable(item(slug), "kritik")).toBe(false);
  });

  it("diğerleri satın alınır; hanenin aynı adlı kendi kalemi de", () => {
    expect(isBuyable(item("icme-suyu", "Su"), "kritik")).toBe(true);
    expect(isBuyable(item("dijital-yedek"), "iyi")).toBe(true);
    expect(isBuyable(item("nakit-para", "Para & belge", "hh-1"), "kritik")).toBe(true);
  });
});

describe("autoNickname (karşılama)", () => {
  it("otomatik ad yaşa uyar; yazılan ad ve yaşı bilinmeyen kişi değişmez", () => {
    expect(autoNickname("Yetişkin C", 8 * 12)).toBe("Çocuk C");
    expect(autoNickname("Çocuk C", 30 * 12)).toBe("Yetişkin C");
    expect(autoNickname("Yetişkin B", 10)).toBe("Bebek B");
    expect(autoNickname("Yetişkin B", 18 * 12)).toBe("Yetişkin B");
    expect(autoNickname("Deniz", 8 * 12)).toBe("Deniz");
    expect(autoNickname("Bebek", 8 * 12)).toBe("Bebek");
    expect(autoNickname("Yetişkin C", -1)).toBe("Yetişkin C");
  });
});
