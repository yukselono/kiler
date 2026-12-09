import { describe, expect, it } from "vitest";
import { loadCatalogSeed, toCatalogRow } from "@/lib/catalog/seed";
import {
  canonicalCategory,
  classifyCheckInterval,
  createMatcher,
  excelSerialToIso,
  formatCheckInterval,
  formatStorageHint,
  householdSlug,
  isFoodItem,
  lotDateType,
  mapOrderStatus,
  matchCatalog,
  normalizeStore,
  parseCheckInterval,
  parseDateCell,
  parseDateCellDetailed,
  parseDone,
  parseMoney,
  parsePriority,
  parseStorageHint,
} from "@/lib/import/mapping";

const catalog = loadCatalogSeed().map((it, i) => toCatalogRow(it, i));

describe("AC-IMP-02: kontrol sıklığı", () => {
  it.each([
    ["Ayda bir", 30],
    ["3 ayda bir", 90],
    ["6 ayda bir", 180],
    ["Yılda bir", 365],
    ["2 ayda bir", 60],
    ["10 günde bir", 10],
    ["Haftada bir", 7],
    ["her ay", 30],
    ["6 ayda 1", 180],
    ["yılda 1 kez", 365],
    ["aylık", 30],
    ["2 yılda bir", 730],
  ] as const)("%s → %i gün", (text, days) => {
    expect(parseCheckInterval(text)).toBe(days);
  });

  it.each(["SKT'ye göre", "SKT’ye göre", "Tek sefer", "", null])("%s → null (görev yok)", (text) => {
    expect(classifyCheckInterval(text)).toEqual({ days: null, recognized: true });
  });

  it("anlaşılamayan metin işaretlenir (not olarak saklanır)", () => {
    expect(classifyCheckInterval("ara sıra")).toEqual({ days: null, recognized: false });
  });

  it("dışa aktarma metni geri okunur", () => {
    for (const d of [7, 14, 30, 60, 90, 180, 365, 730, 45]) expect(parseCheckInterval(formatCheckInterval(d))).toBe(d);
    expect(formatCheckInterval(180)).toBe("6 ayda bir");
    expect(formatCheckInterval(null)).toBe("");
  });
});

describe("öncelik", () => {
  it.each([
    ["Kritik", "kritik"],
    ["KRİTİK", "kritik"],
    ["Önemli", "onemli"],
    ["İyi olur", "iyi"],
    ["Doktora sor", "doktora"],
    ["Çok önemli", "kritik"],
  ] as const)("%s → %s", (text, p) => expect(parsePriority(text)).toBe(p));
  it("boş ve bilinmeyen", () => {
    expect(parsePriority("")).toBeNull();
    expect(parsePriority(null)).toBeNull();
    expect(parsePriority("belki")).toBeNull();
  });
});

describe("Tamam", () => {
  it.each([true, "TRUE", "true", "✓", "✔", "✔️", "x", "X", "evet", "1", 1, "Tamam"])("%s → true", (v) => {
    expect(parseDone(v)).toBe(true);
  });
  it.each([false, "FALSE", "", null, 0, "hayır", "Yok"])("%s → false", (v) => {
    expect(parseDone(v)).toBe(false);
  });
});

describe("saklama ipucu", () => {
  it("Yaz/Kış", () => {
    expect(parseStorageHint("Yaz: balkon · Kış: merdiven altı")).toEqual({ summer: "balkon", winter: "merdiven altı" });
    expect(parseStorageHint("Yaz: balkon / Kış: merdiven altı")).toEqual({ summer: "balkon", winter: "merdiven altı" });
    expect(parseStorageHint("yazın balkon, kışın merdiven altı")).toEqual({ summer: "balkon", winter: "merdiven altı" });
    expect(parseStorageHint("Yaz: serin yer · Kış: balkon · Kapalı kutuda")).toEqual({ summer: "serin yer", winter: "balkon", text: "Kapalı kutuda" });
  });
  it("düz metin", () => {
    expect(parseStorageHint("Kiler dolabı")).toEqual({ text: "Kiler dolabı" });
    expect(parseStorageHint("Kiler, üst raf")).toEqual({ text: "Kiler, üst raf" });
    expect(parseStorageHint("")).toBeNull();
  });
  it("biçimle → oku", () => {
    const hint = { summer: "balkon", winter: "merdiven altı" };
    expect(formatStorageHint(hint)).toBe("Yaz: balkon · Kış: merdiven altı");
    expect(parseStorageHint(formatStorageHint(hint))).toEqual(hint);
  });
});

describe("SKT hücresi", () => {
  it("Excel tarihi, seri numarası, metinler", () => {
    expect(parseDateCell(new Date(Date.UTC(2027, 7, 15)))).toEqual({ iso: "2027-08-15", precision: "day" });
    expect(parseDateCell(new Date(Date.UTC(2027, 8, 1)), "mm/yyyy")).toEqual({ iso: "2027-09-30", precision: "month" });
    expect(parseDateCell(45658)).toEqual({ iso: "2025-01-01", precision: "day" });
    expect(excelSerialToIso(45658)).toBe("2025-01-01");
    expect(parseDateCell("08/2027")).toEqual({ iso: "2027-08-31", precision: "month" });
    expect(parseDateCell("15.08.2027")).toEqual({ iso: "2027-08-15", precision: "day" });
    expect(parseDateCell("Ağu 2027")).toEqual({ iso: "2027-08-31", precision: "month" });
    expect(parseDateCell("2027")).toEqual({ iso: "2027-12-31", precision: "year" });
  });
  it("okunamayan metin", () => {
    expect(parseDateCellDetailed("kutuda yazıyor")).toEqual({ date: null, status: "invalid" });
    expect(parseDateCellDetailed("")).toEqual({ date: null, status: "empty" });
  });
});

describe("tarih türü", () => {
  it("gıda → TETT (ya da seçilen), diğer → SKT", () => {
    expect(isFoodItem({ category: "Gıda", name: "Pirinç" })).toBe(true);
    expect(isFoodItem({ category: "Bebek", name: "Bebek maması" })).toBe(true);
    expect(isFoodItem({ category: "Bebek", name: "Bebek bezi" })).toBe(false);
    expect(lotDateType({ category: "Gıda", name: "Pirinç" }, true)).toBe("TETT");
    expect(lotDateType({ category: "Gıda", name: "Pirinç" }, true, { foodDateType: "STT" })).toBe("STT");
    expect(lotDateType({ category: "Bebek", name: "Bebek maması" }, true)).toBe("TETT");
    expect(lotDateType({ category: "Sağlık", name: "Ateş düşürücü" }, true)).toBe("SKT");
    expect(lotDateType({ category: "Enerji", name: "Fener" }, false)).toBe("none");
  });
});

describe("mağaza, durum, tutar, kategori", () => {
  it("mağaza adları", () => {
    expect(normalizeStore("migros sanal market")).toBe("Migros");
    expect(normalizeStore("hepsi burada")).toBe("Hepsiburada");
    expect(normalizeStore("eczaneden")).toBe("Eczane");
    expect(normalizeStore("sucu")).toBe("Su bayii");
    expect(normalizeStore("Bebek mağazası")).toBe("Bebek mağazası");
    expect(normalizeStore("Diğer")).toBe("Diğer");
    expect(normalizeStore("Trendyol")).toBe("Trendyol");
    expect(normalizeStore("")).toBeNull();
  });
  it("sipariş durumu", () => {
    expect(mapOrderStatus("Verildi")).toBe("placed");
    expect(mapOrderStatus("Kargoda")).toBe("shipped");
    expect(mapOrderStatus("Teslim alındı")).toBe("delivered");
    expect(mapOrderStatus("Geldi")).toBe("delivered");
    expect(mapOrderStatus("İptal")).toBe("cancelled");
    expect(mapOrderStatus("bilinmeyen")).toBeNull();
  });
  it("tutar", () => {
    expect(parseMoney(89.7)).toBe(89.7);
    expect(parseMoney("2.499,80 TL")).toBe(2499.8);
    expect(parseMoney("85,50")).toBe(85.5);
    expect(parseMoney("₺1.249,90")).toBe(1249.9);
    expect(parseMoney("1,249.90")).toBe(1249.9);
    expect(parseMoney("abc")).toBeNull();
  });
  it("kategori", () => {
    expect(canonicalCategory("GIDA")).toBe("Gıda");
    expect(canonicalCategory("Temizlik")).toBe("Hijyen");
    expect(canonicalCategory("Para ve belge")).toBe("Para & belge");
    expect(canonicalCategory("Yapılacaklar")).toBe("Yapılacak");
    expect(canonicalCategory("Eğlence")).toBeNull();
  });
  it("hane kalemi slug'ı", () => {
    expect(householdSlug("Çay ve kahve")).toBe("h-cay-ve-kahve");
    expect(householdSlug("Bulaşık deterjanı")).toBe("h-bulasik-deterjani");
  });
});

describe("katalog eşleme", () => {
  const cases: [string, string | null, string][] = [
    ["İçme suyu (damacana)", "Su", "icme-suyu"],
    ["icme suyu", "Su", "icme-suyu"],
    ["Ton balığı", "Gıda", "protein-konservesi"],
    ["Pirinç", "Gıda", "kuru-gida"],
    ["Kırmızı mercimek", "Gıda", "kuru-baklagil"],
    ["Yulaf ezmesi", "Gıda", "kahvaltilik-sut"],
    ["Zeytin yağı", "Gıda", "sivi-yag"],
    ["Bebek bezi (4 numara)", "Bebek", "bebek-bezi"],
    ["Tuvalet kağıdı", "Hijyen", "tuvalet-kagidi"],
    ["Gaz kartuşu", "Pişirme", "kamp-ocagi-kartus"],
    ["Powerbank 20.000 mAh", "Enerji", "powerbank"],
    ["Pil AA", "Enerji", "pil-aa"],
    ["AAA pil", "Enerji", "pil-aaa"],
    ["El feneri", "Enerji", "alan-lambasi"],
    ["Yangın tüpü (2 kg)", "Güvenlik", "yangin-sondurucu"],
    ["Yangın Battaniyesi 120x120", null, "yangin-battaniyesi"],
    ["Yedek şarj kablosu", null, "sarj-kablosu"],
  ];
  it.each(cases)("%s → %s/%s", (name, category, slug) => {
    expect(matchCatalog(name, category, catalog).match?.slug).toBe(slug);
  });

  it.each(["Çay ve kahve", "Bulaşık deterjanı", "Mum", "Uzatma kablosu", "Alüminyum folyo"])("%s → eşleşme yok (yeni kalem)", (name) => {
    expect(matchCatalog(name, null, catalog).match).toBeNull();
  });

  it("puan ve adaylar", () => {
    const r = matchCatalog("Kalın çöp poşeti", "Hijyen", catalog);
    expect(r.match?.slug).toBe("cop-poseti");
    expect(r.match!.score).toBeGreaterThanOrEqual(0.72);
    expect(r.candidates.length).toBeGreaterThan(0);
    expect(r.candidates[0].slug).toBe("cop-poseti");
  });

  it("aynı kategori önce gelir", () => {
    const items = [
      { slug: "a", name: "Battaniye", category: "Isınma" },
      { slug: "b", name: "Battaniye", category: "Bebek" },
    ];
    const m = createMatcher(items, { aliases: {} });
    expect(m.match("Battaniye", "Bebek").match?.slug).toBe("b");
    expect(m.match("Battaniye", "Isınma").match?.slug).toBe("a");
  });
});
