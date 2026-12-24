import { describe, expect, it } from "vitest";
import { convertLotToTargetUnit } from "@/lib/engine/gap";
import type { CatalogItemInput, LotInput } from "@/lib/engine/types";
import { type FoodFact, foodKey, piecesFromText, withFoodPack } from "@/lib/inventory/food-pack";
import { receiptLineQuantity } from "@/lib/receipt/lines";

const DRY: CatalogItemInput = { slug: "kuru-gida", name: "Kuru gıda", category: "Gıda", unit: "kcal", packSize: 1000, packUnit: "g", kcalPerPack: 3500, defaultPriority: "kritik" };
const kcal = (quantity: number, unit: string, names: { product?: string; receipt?: string } = {}, product: LotInput["product"] = null, fact?: FoodFact) => {
  const facts = fact ? { [foodKey(DRY.slug, unit, names, product)]: fact } : {};
  const lot: LotInput = { id: "l", slug: DRY.slug, quantity, unit, status: "active", dateType: "none", product };
  return Math.round(convertLotToTargetUnit(withFoodPack(lot, DRY, names, facts), "kcal", DRY)!);
};

describe("gıda kaydının kalorisi", () => {
  it("“100'lü” ürün 100 paket sayılmaz", () => {
    expect(kcal(100, "adet", { receipt: "KRAKER 100'LÜ" })).toBe(690); // tek 150 g paket
    expect(kcal(200, "adet", { receipt: "BİLİNMEYEN 100 LÜ" })).toBe(7000); // iki katalog paketi
    expect(kcal(30, "adet", {}, { packSize: 30, packUnit: "adet", kcalPerPack: 2100 })).toBe(2100);
    expect(kcal(15, "adet", {}, { packSize: 30, packUnit: "adet", kcalPerPack: 2100 })).toBe(1050);
    expect(kcal(2, "paket", {}, { packSize: 30, packUnit: "adet", kcalPerPack: 2100 })).toBe(4200);
  });

  it("paket boyutu adda ya da fişte yazıyorsa kullanılır, yazmıyorsa ada göre tipik paket", () => {
    expect(kcal(2, "adet", { receipt: "BURGU MAKARNA 500G" })).toBe(3550);
    expect(kcal(1, "paket", { product: "Pilavlık bulgur 2 kg" })).toBe(6900);
    expect(kcal(9, "paket", { product: "Ezogelin çorbası" })).toBe(1989);
    expect(kcal(2, "adet", { product: "Domates salçası" })).toBe(1120);
    expect(kcal(1, "adet", { receipt: "XYZ 250 G" })).toBe(875);
  });

  it("çay ve tuz kalori saymaz, ölçüyle girilse de", () => {
    expect(kcal(100, "adet", { receipt: "SİYAH ÇAY 100'LÜ" })).toBe(0);
    expect(kcal(1000, "g", { product: "Türk kahvesi" })).toBe(0);
  });

  it("ürünün kendi kalorisi önce gelir; bilgisi olmayan kayıt eskisi gibi sayılır", () => {
    expect(kcal(3, "paket", { product: "Makarna" }, { packSize: 400, packUnit: "g", kcalPerPack: 1400 })).toBe(4200);
    expect(kcal(2, "adet")).toBe(7000);
    expect(kcal(500, "g")).toBe(1750);
  });

  it("kalori hedefli olmayan kalem ve kcal kaydı değişmez", () => {
    const battery = { quantity: 8, unit: "adet", product: null };
    expect(withFoodPack(battery, { slug: "pil-aa", category: "Enerji", unit: "adet", ruleKey: "energy.battery_aa" }, { receipt: "PİL 4'LÜ" })).toBe(battery);
    const direct = { quantity: 5000, unit: "kcal", product: null };
    expect(withFoodPack(direct, DRY, { product: "Makarna" })).toBe(direct);
  });

  it("yapay zekânın bilgisi ad tablosundan önce, ürünün kendi kalorisinden sonra gelir", () => {
    const fact: FoodFact = { pieces: null, packG: 300, kcalPer100: 400, shelfStable: true };
    expect(kcal(40, "adet", { receipt: "XYZ" }, null, fact)).toBe(48_000);
    expect(kcal(40, "adet", { receipt: "XYZ" }, null, { ...fact, pieces: 20 })).toBe(2400);
    expect(kcal(2, "adet", { product: "Makarna" }, null, fact)).toBe(2400);
    expect(kcal(2, "adet", {}, { packSize: 500, packUnit: "g" }, fact)).toBe(4000);
    expect(kcal(2, "adet", {}, { packSize: 500, packUnit: "g", kcalPerPack: 1700 }, fact)).toBe(3400);
    expect(kcal(2, "L", {}, null, { ...fact, packG: 1000, kcalPer100: 60 })).toBe(1200);
    expect(kcal(2, "adet", { receipt: "EKMEK" }, null, { ...fact, shelfStable: false })).toBe(0);
    // Tanınmayan ürün: eski tahmin
    expect(kcal(2, "adet", {}, null, { ...fact, packG: null, kcalPer100: null })).toBe(7000);
  });

  it("hanenin kendi gıda kaleminde miktar değişmez, parçanın kalorisi bulunur", () => {
    const own = { slug: "yumurta", category: "Gıda", unit: "adet", ruleKey: null };
    const lot = { quantity: 30, unit: "adet", product: null };
    const key = foodKey(own.slug, "adet", {});
    const out = withFoodPack(lot, own, {}, { [key]: { pieces: 30, packG: 1500, kcalPer100: 140, shelfStable: true } });
    expect(out).toMatchObject({ quantity: 30, unit: "adet", product: { kcalPerPack: 70 } });
  });

  it("parça sayısı yazıdan okunur, ölçüyle karışmaz", () => {
    expect(piecesFromText("SALLAMA ÇAY 100'LÜ")).toBe(100);
    expect(piecesFromText("GOFRET 24 ADET")).toBe(24);
    expect(piecesFromText("BİSKÜVİ 3 LÜ 210G")).toBe(3);
    for (const t of ["SU 5 LT", "SÜT 1 L", "YULAFLI BAR 40G", "MAKARNA 500G", null]) expect(piecesFromText(t)).toBeNull();
  });

  it("fişte gıda paketi paket, pil adet olarak gelir", () => {
    const food = { count: 2, packSize: 100, packUnit: "adet" as const, category: "Gıda" as const, catalogItemId: "x" };
    expect(receiptLineQuantity(food)).toEqual({ quantity: 2, unit: "paket" });
    expect(receiptLineQuantity({ ...food, category: "Enerji", packSize: 4 })).toEqual({ quantity: 8, unit: "adet" });
    // Haneye özel yeni kalem (yumurta) tek tek sayılır
    expect(receiptLineQuantity({ ...food, count: 1, packSize: 30, catalogItemId: null })).toEqual({ quantity: 30, unit: "adet" });
  });
});
