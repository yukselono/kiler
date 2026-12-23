import { describe, expect, it } from "vitest";
import { loadCatalogSeed } from "@/lib/catalog/seed";
import { FOOD_PICKS, mixKcal, PICK_TITLES, pickMix, picksFor, shelfText } from "@/lib/plan/picks";

describe("Ne almalı", () => {
  it("en dayanıklı ve saklaması en kolay ürün başta; hazır pilav sonda", () => {
    const titles = picksFor("hazir-yemek-konservesi").map((p) => p.title);
    expect(titles[0]).toBe("Barbunya pilaki 400 g");
    expect(titles.at(-1)).toBe("Hazır nohutlu bulgur pilavı 250 g");
    expect(picksFor("kahvaltilik-sut").at(-1)!.title).toBe("UHT süt 1 L");
  });

  it("17.378 kcal dört ürüne bölünür, en fazla bir paket fazlası olur", () => {
    const options = picksFor("hazir-yemek-konservesi");
    const counts = pickMix(options, 17_378);
    expect(Object.keys(counts)).toHaveLength(4);
    const total = mixKcal(options, counts);
    expect(total).toBeGreaterThanOrEqual(17_378);
    expect(total).toBeLessThan(17_378 + 590);
  });

  it("küçük eksikte tek paket yeter; eksik yoksa sepet boştur", () => {
    const options = picksFor("sivi-yag");
    expect(pickMix(options, 500)).toEqual({ [options[0].title]: 1 });
    expect(pickMix(options, 0)).toEqual({});
  });

  it("herkes vejetaryense etli ve balıklılar çıkar", () => {
    expect(picksFor("protein-konservesi", { vegetarianOnly: true })).toEqual([]);
    expect(picksFor("hazir-yemek-konservesi", { vegetarianOnly: true }).some((p) => p.meat)).toBe(false);
  });

  it("katalogdaki kalori hedefli her kalemin önerisi var, adlar tekrarsız", () => {
    const kcalSlugs = loadCatalogSeed().filter((c) => c.unit === "kcal").map((c) => c.slug);
    expect(Object.keys(FOOD_PICKS).sort()).toEqual([...kcalSlugs].sort());
    expect(new Set(PICK_TITLES).size).toBe(PICK_TITLES.length);
  });

  it("süre metni", () => {
    expect(shelfText(30)).toBe("≈ 2,5 yıl dayanır");
    expect(shelfText(10)).toBe("≈ 10 ay dayanır");
  });
});
