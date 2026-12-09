/** Tur ekranının saf yardımcıları: −/+ adımı, yeni lot birimi, "tarih yok", başlık/sıra, kalem önerisi, tur özeti. */
import { describe, expect, it } from "vitest";
import type { OfflineCatalogItem, OfflineLocation, OfflineLot, OfflineProduct, TourState } from "@/lib/offline/db";
import { filterCatalog, suggestCatalogItems } from "@/lib/offline/suggest";
import { summarizeTour } from "@/lib/offline/tour";
import { defaultDateType, defaultLotUnit, lotMissingDate, quantityStep, sortTourLots, toTourLot } from "@/lib/offline/view";

let n = 0;
function item(p: Partial<OfflineCatalogItem> & Pick<OfflineCatalogItem, "name">): OfflineCatalogItem {
  n += 1;
  return { id: `item-${n}`, slug: `kalem-${n}`, category: "Gıda", unit: "adet", dateTypeDefault: "TETT", packSize: null, packUnit: null, householdId: null, sort: n, ...p };
}
function lot(p: Partial<OfflineLot> & Pick<OfflineLot, "id">): OfflineLot {
  return {
    catalogItemId: "item-x",
    productId: null,
    locationId: "L1",
    quantity: 1,
    unit: "adet",
    dateType: "TETT",
    expiresOn: null,
    datePrecision: null,
    status: "active",
    openedOn: null,
    useWithinDaysAfterOpen: null,
    acquiredOn: null,
    note: null,
    needsCheck: false,
    lastVerifiedAt: null,
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-01T10:00:00.000Z",
    version: 1,
    ...p,
  };
}
const pack = (packSize: number | null, packUnit: string | null) => ({ packSize, packUnit });

describe("quantityStep", () => {
  it("sayım birimlerinde 1, ölçü birimlerinde bir paket", () => {
    expect(quantityStep("adet", pack(4, "adet"))).toBe(1);
    expect(quantityStep("L", pack(5, "L"))).toBe(5);
    expect(quantityStep("ml", pack(1.5, "L"))).toBe(1500);
    expect(quantityStep("L", null, null)).toBe(1);
  });

  it("ürünün paketi yoksa ya da lotun birimine çevrilemiyorsa kalemin paketi", () => {
    expect(quantityStep("L", pack(null, null), pack(5, "L"))).toBe(5);
    expect(quantityStep("L", pack(500, "g"), pack(5, "L"))).toBe(5);
    expect(quantityStep("L", pack(1.5, "L"), pack(5, "L"))).toBe(1.5);
  });
});

describe("defaultLotUnit", () => {
  it("kalori ile ölçülen kalemler paket adediyle sayılır", () => {
    expect(defaultLotUnit({ unit: "kcal", packSize: 160, packUnit: "g" }, pack(400, "g"))).toEqual({ unit: "adet", step: 1, initial: 1 });
  });
  it("sayım biriminde başlangıç paket içeriği (4'lü pil → 4)", () => {
    expect(defaultLotUnit({ unit: "adet", packSize: null, packUnit: null }, pack(4, "adet"))).toEqual({ unit: "adet", step: 1, initial: 4 });
    expect(defaultLotUnit({ unit: "rulo", packSize: 32, packUnit: "rulo" }, null)).toEqual({ unit: "rulo", step: 1, initial: 32 });
  });
  it("ölçü biriminde adım ve başlangıç bir paket; ürün paketi çevrilemezse kalemin paketi", () => {
    expect(defaultLotUnit({ unit: "L", packSize: 5, packUnit: "L" }, null)).toEqual({ unit: "L", step: 5, initial: 5 });
    expect(defaultLotUnit({ unit: "L", packSize: 5, packUnit: "L" }, pack(1500, "ml"))).toEqual({ unit: "L", step: 1.5, initial: 1.5 });
    expect(defaultLotUnit({ unit: "L", packSize: 5, packUnit: "L" }, pack(500, "g"))).toEqual({ unit: "L", step: 5, initial: 5 });
    expect(defaultLotUnit({ unit: "L", packSize: null, packUnit: null }, null)).toEqual({ unit: "L", step: 1, initial: 1 });
  });
});

describe("tarih kuralları", () => {
  it("tarih gerektiren lotta tarih yoksa 'Tarih yok'", () => {
    expect(lotMissingDate({ dateType: "TETT", expiresOn: null }, { dateTypeDefault: "TETT" })).toBe(true);
    expect(lotMissingDate({ dateType: "TETT", expiresOn: "2027-05-31" }, { dateTypeDefault: "TETT" })).toBe(false);
    expect(lotMissingDate({ dateType: "none", expiresOn: null }, { dateTypeDefault: "SKT" })).toBe(true);
    expect(lotMissingDate({ dateType: "none", expiresOn: null }, { dateTypeDefault: "none" })).toBe(false);
    expect(lotMissingDate({ dateType: "check", expiresOn: null }, { dateTypeDefault: "TETT" })).toBe(false);
  });
  it("önerilen tarih türü: lotunki, yoksa kalemin varsayılanı, yoksa SKT", () => {
    expect(defaultDateType({ dateType: "STT" }, { dateTypeDefault: "TETT" })).toBe("STT");
    expect(defaultDateType({ dateType: "none" }, { dateTypeDefault: "TETT" })).toBe("TETT");
    expect(defaultDateType({ dateType: "none" }, { dateTypeDefault: "none" })).toBe("SKT");
    expect(defaultDateType(null, null)).toBe("SKT");
  });
});

describe("kart başlığı ve sıra", () => {
  const konserve = item({ name: "Protein konservesi", unit: "kcal", packSize: 160, packUnit: "g" });
  const product: OfflineProduct = {
    id: "p1",
    catalogItemId: konserve.id,
    householdId: "hh",
    brand: "Dardanel",
    name: "Ton Balığı",
    barcode: "8690000000017",
    packSize: 4 * 80,
    packUnit: "g",
    imageUrl: null,
    source: "manual",
    updatedAt: "2026-12-01T10:00:00.000Z",
  };

  it("ürün varsa marka + ad, alt satırda kalem ve paket; yoksa kalem adı", () => {
    expect(toTourLot(lot({ id: "a" }), konserve, product)).toMatchObject({ title: "Dardanel Ton Balığı", subtitle: "Protein konservesi · 320 g" });
    expect(toTourLot(lot({ id: "b" }), konserve, null)).toMatchObject({ title: "Protein konservesi", subtitle: null });
    expect(toTourLot(lot({ id: "c" }), null, null).title).toBe("Bilinmeyen kalem");
  });

  it("Türkçe alfabe sırası, aynı başlıkta tarih (tarihsiz sonda)", () => {
    const mk = (id: string, name: string, expiresOn: string | null = null) => toTourLot(lot({ id, expiresOn }), item({ name }), null);
    const sorted = sortTourLots([mk("1", "Su"), mk("2", "Çorba", null), mk("3", "Çorba", "2027-01-31"), mk("4", "Cips"), mk("5", "İçme suyu")]);
    expect(sorted.map((t) => t.lot.id)).toEqual(["4", "3", "2", "5", "1"]);
  });
});

describe("katalog kalemi önerisi", () => {
  const catalog = [
    item({ name: "İçme suyu", category: "Su", unit: "L", packSize: 5, packUnit: "L" }),
    item({ name: "Protein konservesi (ton, sardalya, kavurma)", unit: "kcal" }),
    item({ name: "Baklagil konservesi (nohut, barbunya)", unit: "kcal" }),
    item({ name: "Pil AA", category: "Enerji", dateTypeDefault: "SKT" }),
    item({ name: "Tuvalet kağıdı", category: "Hijyen", unit: "rulo", dateTypeDefault: "none" }),
  ];

  it("ürün adı ve Open Food Facts kategorilerinden öneri", () => {
    expect(suggestCatalogItems(catalog, { name: "Dardanel Ton Balığı", categories: ["en:canned-foods", "en:canned-tunas"] })[0].name).toMatch(/^Protein konservesi/);
    expect(suggestCatalogItems(catalog, { name: "Erikli Doğal Kaynak Suyu", categories: ["en:waters", "en:spring-waters"] })[0].name).toBe("İçme suyu");
    expect(suggestCatalogItems(catalog, { name: "Burcu Nohut", categories: ["en:chickpeas"] })[0].name).toMatch(/^Baklagil/);
    expect(suggestCatalogItems(catalog, { name: "Duracell Plus", categories: ["en:batteries"] })[0].name).toBe("Pil AA");
    expect(suggestCatalogItems(catalog, { name: "", categories: [] })).toEqual([]);
  });

  it("arama kutusu: büyük/küçük harf ve Türkçe karakterden bağımsız, tüm sözcükler", () => {
    expect(filterCatalog(catalog, "KONSERVE").map((c) => c.name)).toHaveLength(2);
    expect(filterCatalog(catalog, "icme").map((c) => c.name)).toEqual(["İçme suyu"]);
    expect(filterCatalog(catalog, "kağıt tuvalet").map((c) => c.name)).toEqual([]);
    expect(filterCatalog(catalog, "tuvalet kağ").map((c) => c.name)).toEqual(["Tuvalet kağıdı"]);
    expect(filterCatalog(catalog, "  ")).toHaveLength(catalog.length);
  });
});

describe("tur özeti", () => {
  it("dolaşılan konumlar, doğrulanan/tarihlenen/eklenen lotlar ve eksik tarihler", () => {
    const konserve = item({ name: "Konserve", dateTypeDefault: "TETT" });
    const pil = item({ name: "Pil", dateTypeDefault: "SKT" });
    const catalogById = new Map([konserve, pil].map((c) => [c.id, c]));
    const locations: OfflineLocation[] = [
      { id: "L1", name: "Kiler", qrToken: "t1", sort: 1 },
      { id: "L2", name: "Balkon", qrToken: "t2", sort: 2 },
      { id: "L3", name: "Bodrum", qrToken: "t3", sort: 3 },
    ];
    const lots = [
      lot({ id: "a", catalogItemId: konserve.id, locationId: "L1" }),
      lot({ id: "b", catalogItemId: konserve.id, locationId: "L1", expiresOn: "2027-06-30", datePrecision: "month" }),
      lot({ id: "c", catalogItemId: pil.id, locationId: "L2", dateType: "SKT" }),
      lot({ id: "d", catalogItemId: pil.id, locationId: "L3", dateType: "SKT" }),
      lot({ id: "e", catalogItemId: konserve.id, locationId: "L1", status: "consumed" }),
    ];
    const tour: TourState = {
      id: "current",
      householdId: "hh",
      startedAt: "2026-12-09T09:00:00.000Z",
      endedAt: null,
      visitedLocationIds: ["L1", "L2"],
      verifiedLotIds: ["a", "b"],
      datedLotIds: ["b"],
      addedLotIds: ["c"],
    };
    expect(summarizeTour(tour, lots, locations, catalogById)).toEqual({
      startedAt: tour.startedAt,
      verified: 2,
      dated: 1,
      added: 1,
      locations: [
        { locationId: "L1", name: "Kiler", total: 2, verified: 2, dated: 1, undated: 1 },
        { locationId: "L2", name: "Balkon", total: 1, verified: 0, dated: 0, undated: 1 },
      ],
      undatedVisited: 2,
      undatedAll: 3,
    });
  });
});
