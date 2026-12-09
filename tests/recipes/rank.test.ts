import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import YAML from "yaml";
import { RECIPES } from "@/data/recipes.tr";
import { offlinePantryLots } from "@/lib/recipes/offline";
import { filterRecipes, ingredientMatch, type PantryLot, rankRecipes, scoreRecipe } from "@/lib/recipes/rank";

const today = "2026-12-09";
let n = 0;
const lot = (slug: string, detail: string | null, over: Partial<PantryLot> = {}): PantryLot => ({
  id: `l${++n}`,
  slug,
  category: "Gıda",
  title: detail ?? slug,
  detail,
  expiry: null,
  dateType: "TETT",
  ...over,
});
const byId = (id: string) => RECIPES.find((r) => r.id === id)!;

describe("tarif verisi", () => {
  const catalog = YAML.parse(readFileSync("data/seed/catalog.tr.yaml", "utf8")) as { slug: string; category: string }[];
  const slugs = new Set(catalog.map((c) => c.slug));

  it("en az 25 tarif; kimlikler benzersiz; her malzeme katalogdaki bir kaleme ya da kategoriye bağlı", () => {
    expect(RECIPES.length).toBeGreaterThanOrEqual(25);
    expect(new Set(RECIPES.map((r) => r.id)).size).toBe(RECIPES.length);
    for (const r of RECIPES) {
      expect(r.steps.length, r.id).toBeGreaterThan(0);
      expect(r.ingredients.some((i) => !i.optional && !i.staple), r.id).toBe(true);
      expect(new Set(r.ingredients.map((i) => i.key)).size, r.id).toBe(r.ingredients.length);
      for (const ing of r.ingredients) {
        expect(ing.slugs?.length || ing.categories?.length, `${r.id}/${ing.key}`).toBeTruthy();
        for (const s of ing.slugs ?? []) expect(slugs.has(s), `${r.id}/${ing.key}: ${s}`).toBe(true);
        if (ing.categories) expect(ing.keywords?.length, `${r.id}/${ing.key}`).toBeTruthy();
        // Anahtar sözcükler sadeleştirilmiş yazılır
        for (const k of ing.keywords ?? []) expect(k).toMatch(/^[a-z ]+$/);
      }
    }
  });

  it("pişirmesiz ve susuz tarifler var (kesinti modu)", () => {
    expect(filterRecipes(RECIPES, { noCook: true, lowWater: true }).length).toBeGreaterThanOrEqual(8);
    for (const r of filterRecipes(RECIPES, { lowWater: true })) expect(r.water).not.toBe("normal");
  });
});

describe("malzeme eşleşmesi", () => {
  const mercimek = byId("mercimek-corbasi").ingredients[0];
  it("ürün adındaki anahtar sözcük; genel lot olası eşleşme; başka ürün eşleşmez", () => {
    expect(ingredientMatch(lot("kuru-baklagil", "Duru Kırmızı Mercimek"), mercimek)).toBe("specific");
    expect(ingredientMatch(lot("kuru-baklagil", null), mercimek)).toBe("generic");
    expect(ingredientMatch(lot("kuru-baklagil", "Duru Nohut"), mercimek)).toBeNull();
    expect(ingredientMatch(lot("kuru-gida", "Mercimek"), mercimek)).toBeNull();
  });

  it("katalogda kalemi olmayan malzeme yalnızca ürün adından (kategori + anahtar sözcük)", () => {
    const domates = byId("menemen").ingredients[0];
    expect(ingredientMatch(lot("hazir-yemek-konservesi", "Tat Domates Konservesi"), domates)).toBe("specific");
    expect(ingredientMatch(lot("hazir-yemek-konservesi", null), domates)).toBeNull();
  });

  it("kelime başında eşleşir: 'bal' ton balığını yakalamaz", () => {
    const bal = byId("fistik-ezmeli-galeta").ingredients[2];
    expect(ingredientMatch(lot("enerji-yogun", "Çiçek Balı"), bal)).toBe("specific");
    expect(ingredientMatch(lot("enerji-yogun", "Balık yağı"), bal)).toBe("specific"); // kelime başı: kabul edilen sınır
    expect(ingredientMatch(lot("enerji-yogun", "Fındık ezmesi"), bal)).toBeNull();
    expect(ingredientMatch(lot("seker-bal", null), bal)).toBe("generic");
  });
});

describe("sıralama", () => {
  it("stokta olan malzeme sayısı ve tarihi yaklaşanlar (FEFO) öne çıkar; eksikler listelenir", () => {
    const lots = [
      lot("kuru-gida", "Pilavlık Bulgur", { expiry: "2027-08-01" }),
      lot("kuru-gida", "Baldo Pirinç", { expiry: "2026-12-20" }), // 11 gün
      lot("sivi-yag", null),
      lot("tuz", null),
      lot("kuru-baklagil", "Kırmızı Mercimek", { expiry: "2027-03-01" }),
    ];
    const ranked = rankRecipes(RECIPES, lots, today);
    const ids = ranked.map((r) => r.recipe.id);
    // Pirinç pilavı (tarihi yakın pirinç) bulgur pilavından önce
    expect(ids.indexOf("pirinc-pilavi")).toBeLessThan(ids.indexOf("bulgur-pilavi"));
    const pilav = ranked.find((r) => r.recipe.id === "pirinc-pilavi")!;
    expect(pilav.missing).toEqual([]);
    expect(pilav.soonest).toBe("2026-12-20");
    expect(pilav.urgentCount).toBe(1);
    const ezo = ranked.find((r) => r.recipe.id === "ezogelin")!;
    expect(ezo.missing).toEqual([]);
    // Hiç malzemesi olmayan tarif listelenmez
    expect(ids).not.toContain("humus");
    // Kısmen stokta: eksik malzeme listelenir
    const makarna = scoreRecipe(byId("ton-balikli-makarna"), lots, today);
    expect(makarna.missing.map((m) => m.key)).toEqual(["makarna", "ton"]);
    // Yalnızca yağ / tuz eşleşen tarif önerilmez
    expect(ids).not.toContain("ton-balikli-makarna");
  });

  it("isteğe bağlı malzeme eksikse ceza yok; tek başına tarif önermez", () => {
    const r = scoreRecipe(byId("menemen"), [lot("sivi-yag", null), lot("tuz", null)], today);
    expect(r.missing.map((m) => m.key)).toEqual(["domates"]);
    const onlyOptional = rankRecipes([byId("yulaf-lapasi")], [lot("kuru-meyve", null)], today);
    expect(onlyOptional).toEqual([]);
  });

  it("tarihi geçmiş STT/SKT kullanılmaz; tarihi geçmiş TETT en acil sayılır", () => {
    const expiredSkt = [lot("protein-konservesi", "Ton balığı", { expiry: "2026-12-01", dateType: "SKT" }), lot("pismesiz-karbonhidrat", null)];
    const r1 = scoreRecipe(byId("sardalyali-kraker"), expiredSkt, today);
    expect(r1.missing.map((m) => m.key)).toEqual(["sardalya"]);
    const pastTett = [lot("protein-konservesi", "Ton balığı", { expiry: "2026-12-01", dateType: "TETT" }), lot("pismesiz-karbonhidrat", null)];
    const r2 = scoreRecipe(byId("sardalyali-kraker"), pastTett, today);
    expect(r2.missing).toEqual([]);
    expect(r2.matched[0].daysLeft).toBe(-8);
    expect(r2.score).toBeGreaterThan(scoreRecipe(byId("sardalyali-kraker"), [lot("protein-konservesi", "Ton balığı"), lot("pismesiz-karbonhidrat", null)], today).score);
  });

  it("bir lot tarifte tek malzemeyi karşılar; özgül eşleşme genelden önce gelir", () => {
    // Tek genel "kahvaltılık" lotu hem yulafı hem sütü karşılayamaz
    const r = scoreRecipe(byId("soguk-yulaf"), [lot("kahvaltilik-sut", null)], today);
    expect(r.matched).toHaveLength(1);
    expect(r.missing).toHaveLength(1);
    const both = scoreRecipe(byId("soguk-yulaf"), [lot("kahvaltilik-sut", null), lot("kahvaltilik-sut", "Quaker Yulaf")], today);
    expect(both.missing).toEqual([]);
    expect(both.matched.find((m) => m.ingredient.key === "yulaf")?.generic).toBe(false);
  });

  it("filtreler: pişirmesiz / az su; sınır", () => {
    const lots = [lot("protein-konservesi", "Ton balığı"), lot("kuru-gida", "Makarna"), lot("baklagil-konservesi", "Nohut"), lot("pismesiz-karbonhidrat", null)];
    const noCook = rankRecipes(RECIPES, lots, today, { noCook: true });
    expect(noCook.length).toBeGreaterThan(0);
    expect(noCook.every((r) => r.recipe.cooking === "none")).toBe(true);
    expect(rankRecipes(RECIPES, lots, today, { limit: 2 })).toHaveLength(2);
    const deterministic = rankRecipes(RECIPES, [...lots].reverse(), today).map((r) => r.recipe.id);
    expect(deterministic).toEqual(rankRecipes(RECIPES, lots, today).map((r) => r.recipe.id));
  });

  it("çevrimdışı veriden girdi: çanta lotları ve gıda dışı kalemler hariç, açılmış lotun etkin tarihi", () => {
    const catalogById = new Map([
      ["c1", { id: "c1", slug: "protein-konservesi", name: "Protein konservesi", category: "Gıda" }],
      ["c2", { id: "c2", slug: "powerbank", name: "Powerbank", category: "Enerji" }],
    ]) as unknown as Parameters<typeof offlinePantryLots>[0]["catalogById"];
    const productById = new Map([["p1", { id: "p1", brand: "Dardanel", name: "Ton Balığı" }]]) as unknown as Parameters<typeof offlinePantryLots>[0]["productById"];
    const base = { productId: null, note: null, expiresOn: "2027-05-01", dateType: "TETT", openedOn: null, useWithinDaysAfterOpen: null, status: "active" };
    const lots = [
      { ...base, id: "a", catalogItemId: "c1", productId: "p1", status: "opened", openedOn: "2026-12-08", useWithinDaysAfterOpen: 2 },
      { ...base, id: "b", catalogItemId: "c1", status: "in_bag" },
      { ...base, id: "c", catalogItemId: "c2" },
    ] as unknown as Parameters<typeof offlinePantryLots>[0]["lots"];
    const out = offlinePantryLots({ lots, catalogById, productById });
    expect(out).toEqual([
      { id: "a", slug: "protein-konservesi", category: "Gıda", title: "Dardanel Ton Balığı", detail: "Dardanel Ton Balığı", expiry: "2026-12-10", dateType: "TETT" },
    ]);
  });
});
