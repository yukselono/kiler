import { describe, expect, it } from "vitest";
import { convertLotToTargetUnit, evaluateLot } from "@/lib/engine/gap";
import { DEFAULT_PARAMS } from "@/lib/engine/params";
import type { CatalogItemInput, LotInput } from "@/lib/engine/types";
import { type FoodFact, foodKey, piecesFromText, withFoodPack } from "@/lib/inventory/food-pack";
import { receiptLineQuantity } from "@/lib/receipt/lines";

const DRY: CatalogItemInput = { slug: "kuru-gida", name: "Kuru gıda", category: "Gıda", unit: "kcal", packSize: 1000, packUnit: "g", kcalPerPack: 3500, defaultPriority: "kritik" };
const kcal = (quantity: number, unit: string, names: { product?: string; receipt?: string } = {}, product: LotInput["product"] = null, fact?: FoodFact) => {
  const facts = fact ? { [foodKey(DRY.slug, { quantity, unit }, names, product)]: fact } : {};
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

  it("yapay zekânın birim ağırlığı kullanılır; ürünün kendi kalorisi önce gelir", () => {
    const fact: FoodFact = { unitG: 300, kcalPer100: 400, shelfStable: true };
    expect(kcal(2, "adet", { product: "Makarna" }, null, fact)).toBe(2400);
    expect(kcal(40, "adet", { receipt: "XYZ" }, null, { ...fact, unitG: 15 })).toBe(2400);
    expect(kcal(2, "adet", {}, { packSize: 200, packUnit: "g", kcalPerPack: 700 }, fact)).toBe(1400);
    expect(kcal(24, "adet", {}, { packSize: 960, packUnit: "g", kcalPerPack: 4800 }, { ...fact, unitG: 40 })).toBe(4800);
    expect(kcal(30, "adet", {}, { packSize: 30, packUnit: "adet", kcalPerPack: 2100 }, { ...fact, unitG: 70 })).toBe(2100);
    expect(kcal(2, "L", {}, null, { ...fact, unitG: null, kcalPer100: 60 })).toBe(1200);
    expect(kcal(3, "kg", {}, null, { ...fact, unitG: null, kcalPer100: 350 })).toBe(10_500);
    expect(kcal(2, "adet", { receipt: "EKMEK" }, null, { ...fact, shelfStable: false })).toBe(0);
    expect(kcal(2, "adet", {}, null, { ...fact, unitG: null, kcalPer100: null })).toBe(7000);
  });

  it("yanıt eksik ya da fazla gelse de 100'lü paket 100 paket, bir birim yazan paketten ağır sayılmaz", () => {
    const fact: FoodFact = { unitG: null, kcalPer100: 460, shelfStable: true };
    expect(kcal(100, "adet", { receipt: "KRAKER 100'LÜ" }, null, fact)).toBe(690);
    expect(kcal(6, "adet", { receipt: "KEK 40G" }, null, { ...fact, unitG: 240 })).toBe(6 * 184);
  });

  it("az ve çok adet ayrı sorulur, tüketince anahtar değişmez", () => {
    const key = (quantity: number, unit = "adet") => foodKey("x", { quantity, unit }, { receipt: "BİSKÜVİ" });
    expect(key(3)).toBe(key(1));
    expect(key(100)).not.toBe(key(3));
    expect(key(500, "g")).toBe(key(3, "g"));
  });

  it("hanenin kendi gıda kaleminde miktar değişmez, parçanın kalorisi bulunur", () => {
    const own = { slug: "yumurta", category: "Gıda", unit: "adet", ruleKey: null };
    const lot = { quantity: 30, unit: "adet", product: null };
    const out = withFoodPack(lot, own, {}, { [foodKey(own.slug, lot, {})]: { unitG: 50, kcalPer100: 140, shelfStable: true } });
    expect(out).toMatchObject({ quantity: 30, unit: "adet", product: { kcalPerPack: 70 } });
  });

  it("gerçek olamayacak miktar sayılmaz, büyük ama olası stok sayılır", () => {
    const state = (quantity: number, unit: string) => evaluateLot({ id: "l", slug: DRY.slug, quantity, unit, status: "active", dateType: "none" }, { unit: "kcal" }, DRY, { today: "2026-12-24", planEnd: "2027-01-07", days: 14, evacuation: false, params: DEFAULT_PARAMS });
    expect(state(1000, "adet")).toMatchObject({ state: "implausible", counted: 0, amount: 3_500_000 });
    expect(state(742, "kg")).toMatchObject({ state: "implausible", counted: 0 });
    expect(state(40, "adet")).toMatchObject({ state: "valid", counted: 140_000 });
    expect(state(100, "kg")).toMatchObject({ state: "valid", counted: 350_000 });
  });

  it("parça sayısı yazıdan okunur, ölçüyle karışmaz", () => {
    expect(piecesFromText("SALLAMA ÇAY 100'LÜ")).toBe(100);
    expect(piecesFromText("GOFRET 24 ADET")).toBe(24);
    expect(piecesFromText("BİSKÜVİ 3 LÜ 210G")).toBe(3);
    for (const t of ["SU 5 LT", "SÜT 1 L", "YULAFLI BAR 40G", "MAKARNA 500G", null]) expect(piecesFromText(t)).toBeNull();
  });

  it("iki ürünlü pakette iki boyut birlikte sayılır, “2'li” paketi bölmez", () => {
    const item = { slug: "kahvaltilik-sut", unit: "kcal", category: "Gıda", ruleKey: "food.breakfast" };
    const out = withFoodPack({ quantity: 2, unit: "adet", product: null }, item, { receipt: "ÖRNEK TAHİN 300 G+ PEKMEZ 380 G 2Lİ PAKET" });
    expect(out).toEqual({ quantity: 2, unit: "adet", product: { packSize: 680, packUnit: "g", kcalPerPack: 2992 } });
  });

  it("fişte gıda paketi paket, pil adet olarak gelir", () => {
    const food = { count: 2, packSize: 100, packUnit: "adet" as const, category: "Gıda" as const, catalogItemId: "x" };
    expect(receiptLineQuantity(food)).toEqual({ quantity: 2, unit: "paket" });
    expect(receiptLineQuantity({ ...food, category: "Enerji", packSize: 4 })).toEqual({ quantity: 8, unit: "adet" });
    // Haneye özel yeni kalem (yumurta) tek tek sayılır
    expect(receiptLineQuantity({ ...food, count: 1, packSize: 30, catalogItemId: null })).toEqual({ quantity: 30, unit: "adet" });
  });
});
