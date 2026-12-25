/** Eksik kaydın internetten tamamlanması (SPEC §5.24): aranacak ad, elenen aday, kayda yazılacak miktar. */
import { describe, expect, it } from "vitest";
import { fillFromCandidate, fillRow, fittingCandidates, isIncomplete } from "@/lib/inventory/fill";
import type { LookupCandidate } from "@/lib/receipt/lookup";

type Src = Parameters<typeof fillRow>[0];
const src = (lot: Partial<Src["lot"]> = {}, item: Partial<Src["item"]> = {}, product: Partial<NonNullable<Src["product"]>> | null = null): Src => ({
  lot: { id: "l", version: 3, quantity: 1, unit: "adet", price: null, note: null, ...lot },
  item: { name: "Enerjisi yoğun gıda", category: "Gıda", unit: "kcal", ruleKey: "energyDense", householdId: null, ...item },
  product: product && { name: "Ürün", brand: null, packSize: null, packUnit: null, kcalPerPack: null, url: null, ...product },
});
const cand = (over: Partial<LookupCandidate> = {}): LookupCandidate => ({ name: "yer fıstığı ezmesi", brand: "Örnek", units: 1, kind: "kutu", size: 350, sizeUnit: "g", kcalPer100: 600, price: 200, url: "https://www.migros.com.tr/x-p-1", ...over });

describe("hangi kayıt, hangi adla aranır", () => {
  it("fişteki yazı, mağazası ve boyutuyla aranır; tartıyla girilen kayıtta fiyat verilmez", () => {
    expect(fillRow(src({ quantity: 700, unit: "g", price: 400, note: "Fatura (Migros): ORNEK FISTIK EZMESI 350 G." }))).toMatchObject({
      label: "ORNEK FISTIK EZMESI 350 G.",
      market: "migros",
      store: "Migros",
      category: "Gıda",
      question: { text: "ORNEK FISTIK EZMESI 350 G.", name: null, unitPrice: null, size: "350 g" },
    });
    expect(fillRow(src({ quantity: 2, price: 400, note: "Fiş (BİM): ORNEK EZME" }))).toMatchObject({ market: "hepsi", store: "BİM", question: { unitPrice: 200, size: null } });
  });

  it("fiş yoksa ürünün ya da hanenin kendi kaleminin adı; genel kalem ve kullanıcının notu aranmaz", () => {
    expect(fillRow(src({}, {}, { brand: "Örnek", name: "Ezme", packSize: 350, packUnit: "g" }))).toMatchObject({ label: "Örnek Ezme", question: { size: "350 g" } });
    expect(fillRow(src({}, { name: "Hurma topları", unit: "adet", ruleKey: null, householdId: "h" }))?.label).toBe("Hurma topları");
    expect(fillRow(src())).toBeNull();
    expect(fillRow(src({ note: "Ayşe'nin doğum günü için" }))).toBeNull();
  });

  it("kalorisi ya da sayfası olan ürün, görev ve ürünü belli gıda dışı kayıt tamamdır", () => {
    expect(isIncomplete(src({}, {}, { kcalPerPack: 2100 }))).toBe(false);
    expect(isIncomplete(src({}, {}, { url: "https://ornek.com/x" }))).toBe(false);
    expect(isIncomplete(src({}, { category: "Yapılacak" }))).toBe(false);
    expect(isIncomplete(src({}, { category: "Hijyen", unit: "adet" }, {}))).toBe(false);
    expect(isIncomplete(src({}, { category: "Hijyen", unit: "adet" }))).toBe(true);
  });
});

describe("bulunan ürün kayda yazılır", () => {
  const row = (lot: Partial<Src["lot"]>) => fillRow(src(lot))!;
  it("yazan boyutla çelişen aday elenir", () => {
    const r = row({ note: "Fiş (Migros): ORNEK EZME 350 G" });
    expect(fittingCandidates(r, [cand(), cand({ size: 180 }), cand({ units: 2, size: 175 })]).map((c) => c.size)).toEqual([350, 175]);
  });
  it("tartıyla girilen miktar kalır, paketin kalorisi yazılır", () => {
    expect(fillFromCandidate(row({ quantity: 700, unit: "g", note: "Fiş: ORNEK EZME" }), cand())).toEqual({ name: "yer fıstığı ezmesi", brand: "Örnek", packSize: 350, packUnit: "g", kcalPerPack: 2100, quantity: 700, unit: "g" });
  });
  it("çoklu paket kaplara çevrilir, zaten kap sayılan kayıt çevrilmez", () => {
    const tuna = cand({ units: 6, size: 75, kcalPer100: 200 });
    expect(fillFromCandidate(row({ quantity: 2, note: "Fiş: ORNEK TON" }), tuna)).toMatchObject({ quantity: 12, unit: "kutu", kcalPerPack: 150 });
    expect(fillFromCandidate(row({ quantity: 12, unit: "kutu", note: "Fiş: ORNEK TON" }), tuna)).toMatchObject({ quantity: 12, unit: "kutu" });
  });
  it("100'lü paket 100 adet girildiyse tek pakete iner", () => {
    expect(fillFromCandidate(row({ quantity: 100, note: "Fiş: ORNEK KRAKER 100'LÜ" }), cand({ kind: "paket", size: 150 }))).toMatchObject({ quantity: 1, unit: "paket", packSize: 150 });
  });
});
