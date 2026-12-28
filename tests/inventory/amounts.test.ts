/** Envanterdeki toplamlar (SPEC §5.4): "6 adet" suyun litresi, paketin kilosu ve kalorisi, grup toplamı. */
import { describe, expect, it } from "vitest";
import { convertLotToTargetUnit } from "@/lib/engine/gap";
import { DEFAULT_PARAMS } from "@/lib/engine/params";
import { amountText } from "@/lib/inventory/amount-text";
import { type AmountRow, amountParts, groupTotals, lotAmounts } from "@/lib/inventory/amounts";
import { type FoodFacts, sizeUnits } from "@/lib/inventory/food-pack";
import { stockLotInput } from "@/lib/inventory/stock-input";

const item = (slug: string, category: string, unit: string, ruleKey: string | null, pack: Partial<AmountRow["item"]> = {}): AmountRow["item"] => ({
  slug, category, unit, ruleKey, packSize: null, packUnit: null, kcalPerPack: null, ...pack,
});
const WATER = item("icme-suyu", "Su", "L", "water.drinking", { packSize: 5, packUnit: "L" });
const WASH = item("hijyen-suyu", "Su", "L", "water.hygiene");
const DRY = item("kuru-gida", "Gıda", "kcal", "food.dry", { packSize: 1, packUnit: "kg", kcalPerPack: 3500 });
const LITTER = item("kedi-kumu", "Hijyen", "kg", "hygiene.cat_litter");
const BAGS = item("cop-poseti", "Hijyen", "adet", "hygiene.bags");
const BANK = item("powerbank", "Enerji", "Wh", "energy.powerbank");
const AA = item("pil-aa", "Enerji", "adet", "energy.battery_aa");

const row = (i: AmountRow["item"], quantity: number, unit: string, product: Partial<NonNullable<AmountRow["product"]>> | null = null, over: Partial<AmountRow["lot"]> = {}): AmountRow => ({
  item: i,
  product: product && { brand: null, name: "Ürün", packSize: null, packUnit: null, kcalPerPack: null, valveType: null, ...product },
  lot: { id: "l", quantity, unit, status: "active", dateType: "none", expiresOn: null, openedOn: null, useWithinDaysAfterOpen: null, locationId: null, needsCheck: false, note: null, ...over } as AmountRow["lot"],
});
const of = (r: AmountRow, facts: FoodFacts = {}) => lotAmounts(r, { facts, params: DEFAULT_PARAMS, today: "2027-01-10" });
const plain = (parts: string[]) => parts.map((p) => p.replaceAll("\u00a0", " "));
const parts = (r: AmountRow, facts?: FoodFacts) => plain(amountParts(of(r, facts)));

describe("kaydın toplamı", () => {
  it("adetle girilen suyun litresi: ürünün paketi, yoksa adda ya da fişte yazan boy, yoksa tipik şişe", () => {
    expect(parts(row(WATER, 6, "adet", { name: "Pınarbaşı Su", packSize: 9, packUnit: "L" }))).toEqual(["54 L"]);
    expect(parts(row(WATER, 6, "adet", { name: "Pınarbaşı Su 6x1,5 L" }))).toEqual(["54 L"]);
    expect(parts(row(WATER, 2, "adet", null, { note: "Fiş (Market): PINARBASI SU 6X1,5 L" }))).toEqual(["18 L"]);
    expect(parts(row(WATER, 6, "adet", { name: "Pınarbaşı Su" }))).toEqual(["≈ 30 L"]);
    expect(parts(row(WATER, 5, "L"))).toEqual([]);
  });

  it("plan da aynı litreyi sayar", () => {
    const r = row(WATER, 6, "adet", { name: "Pınarbaşı Su 6x1,5 L" });
    const input = stockLotInput(r.lot, r.product, r.item, {});
    expect(convertLotToTargetUnit(input, "L", WATER)).toBe(54);
    // Boyu başka türden yazan kum kiloya çevrilmez, plan "sayılmıyor" demeye devam eder
    const litter = row(LITTER, 2, "adet", { name: "Topaklanan Kum 5 L" });
    expect(convertLotToTargetUnit(stockLotInput(litter.lot, litter.product, LITTER, {}), "kg", LITTER)).toBeNull();
    expect(parts(litter)).toEqual(["10 L"]);
  });

  it("gıdada kilo ve kalori birlikte; ölçüyle girilende yalnızca kalori", () => {
    expect(parts(row(DRY, 3, "paket", { name: "Makarna 500 g", kcalPerPack: 1775 }))).toEqual(["1,5 kg", "5.330 kcal"]);
    expect(parts(row(DRY, 3, "paket", { name: "Makarna" }))).toEqual(["≈ 1,5 kg", "≈ 5.330 kcal"]);
    expect(parts(row(DRY, 2, "kg", { name: "Pirinç" }))).toEqual(["≈ 7.000 kcal"]);
    expect(parts(row(DRY, 2100, "kcal"))).toEqual([]);
    expect(parts(row(DRY, 1, "paket", { name: "Siyah çay 500 g" }))).toEqual(["500 g"]);
  });

  it("fişteki parça sayısı paketi böler", () => {
    expect(parts(row(DRY, 24, "adet", null, { note: "Fiş (Market): GOFRET 24 ADET 480 G" }))[0]).toBe("480 g");
  });

  it("sütün boyu litreyle yazılır", () => {
    const milk = item("kahvaltilik-sut", "Gıda", "kcal", "food.breakfast", { kcalPerPack: 600 });
    expect(parts(row(milk, 4, "adet", { name: "Süt" }))[0]).toBe("≈ 4 L");
    expect(parts(row(milk, 4, "adet", { name: "Süt", packSize: 1, packUnit: "L" }))[0]).toBe("4 L");
  });

  it("powerbank Wh olur; çöp poşetinin litresi toplam sayılmaz", () => {
    expect(parts(row(BANK, 2, "adet", { name: "Powerbank", packSize: 20000, packUnit: "mAh" }))).toEqual(["148 Wh"]);
    expect(parts(row(BANK, 20000, "mAh"))).toEqual(["74 Wh"]);
    expect(parts(row(BAGS, 3, "rulo", { name: "Çöp poşeti 55 L", packSize: 55, packUnit: "L" }))).toEqual([]);
  });

  it("birimi okunur boyda yazar", () => {
    expect(plain([amountText({ value: 750, unit: "ml", approx: false }), amountText({ value: 0.5, unit: "L", approx: false }), amountText({ value: 1250, unit: "g", approx: true })])).toEqual(["750 ml", "500 ml", "≈ 1,25 kg"]);
  });
});

describe("grup toplamı", () => {
  const totals = (...rows: AmountRow[]) => plain(groupTotals(rows.map((r) => of(r))));

  it("içme ve hijyen suyu ayrı toplanır", () => {
    expect(totals(row(WATER, 5, "L"), row(WATER, 6, "adet", { packSize: 9, packUnit: "L" }), row(WASH, 50, "L"))).toEqual(["59 L içme", "50 L hijyen"]);
  });

  it("kalori, enerji ve pil", () => {
    expect(totals(row(DRY, 3, "paket", { name: "Makarna 500 g", kcalPerPack: 1775 }), row(DRY, 1000, "kcal"))).toEqual(["6.330 kcal"]);
    expect(totals(row(BANK, 20000, "mAh"), row(AA, 40, "adet"), row(BAGS, 30, "adet"))).toEqual(["74 Wh", "40 pil"]);
  });

  it("tarihi geçen ve miktarı olanaksız kayıt toplama girmez", () => {
    const old = { dateType: "SKT", expiresOn: "2026-12-01" } as const;
    expect(totals(row(WATER, 5, "L"), row(WATER, 6, "adet", null, old), row(DRY, 900, "adet", { name: "Pirinç 1 kg" }))).toEqual(["5 L içme"]);
  });
});

describe("boyutu sorulan kayıt", () => {
  const units = (i: AmountRow["item"], unit: string, product: { packSize: number | null; packUnit: string | null; kcalPerPack: number | null } | null = null) => sizeUnits({ quantity: 6, unit, product }, i);

  it("sayıyla girilen su, kum, powerbank ve kalorisi bilinmeyen gıdada sorulur", () => {
    expect(units(WATER, "adet")).toEqual(["L", "ml"]);
    expect(units(LITTER, "paket")).toEqual(["kg", "g", "L"]);
    expect(units(BANK, "adet")).toEqual(["mAh", "Wh"]);
    expect(units(DRY, "paket")).toContain("g");
  });

  it("ölçüyle girilende, tek tek sayılanda ve kalorisi girilmiş gıdada sorulmaz", () => {
    expect(units(WATER, "L")).toEqual([]);
    expect(units(AA, "adet")).toEqual([]);
    expect(units(DRY, "paket", { packSize: 500, packUnit: "g", kcalPerPack: 1775 })).toEqual([]);
    expect(units(DRY, "adet", { packSize: 24, packUnit: "adet", kcalPerPack: null })).toEqual([]);
  });
});
