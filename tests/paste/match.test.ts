/** Not satırlarının kayıtlarla eşleşmesi: ad benzerliği, miktar çevirisi ve model yanıtının doğrulanması (SPEC §5.20). */
import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it, vi } from "vitest";
import { LABEL_MODEL, LabelReadError } from "@/lib/ai/label";
import { matchPaste } from "@/lib/ai/paste";
import { matchByName, type PasteLot, quantityForLot, quantityForLots, quantityForNew, receiptTextOf } from "@/lib/paste/match";
import { parsePaste } from "@/lib/paste/parse";

const TODAY = "2026-12-23";
const CATALOG = [
  { id: "kuru", slug: "kuru-gida", name: "Pişirme gerektiren kuru gıda (pirinç, bulgur, makarna)", category: "Gıda" },
  { id: "tuz", slug: "tuz", name: "Tuz", category: "Gıda" },
  { id: "aa", slug: "pil-aa", name: "Pil AA", category: "Enerji" },
  { id: "aaa", slug: "pil-aaa", name: "Pil AAA", category: "Enerji" },
];
const lot = (over: Partial<PasteLot>): PasteLot => ({
  id: "l",
  title: CATALOG[0].name,
  catalogItemId: "kuru",
  itemName: CATALOG[0].name,
  category: "Gıda",
  receiptText: null,
  quantity: 1,
  unit: "adet",
  expiresOn: null,
  datePrecision: null,
  location: null,
  pack: null,
  countPack: false,
  ...over,
});
const lines = (s: string) => parsePaste(s, TODAY).lines;

describe("matchByName", () => {
  it("fiş satırından ve ürün adından bulur; benzer ama farklı ürünü eşleştirmez", () => {
    const lots = [
      lot({ id: "pirinc", receiptText: "YAYLA BALDO PİRİNÇ 1KG" }),
      lot({ id: "barbunya", title: "Yurt Barbunya pilaki" }),
      lot({ id: "aaa", title: "Pil AAA", itemName: "Pil AAA", catalogItemId: "aaa", category: "Enerji" }),
    ];
    const r = matchByName(lines("Baldo pirinç 1 paket\nBarbunya pilaki 5 adet\nFasulye pilaki 5 adet\n20 adet aa pil\n20 adet aaa pil"), lots, CATALOG);
    expect(r.map((m) => m.lotId)).toEqual(["pirinc", "barbunya", null, null, "aaa"]);
    expect(r[3].catalogItemId).toBe("aa");
  });

  it("harfleri benzeyen farklı ürünü eşleştirmez; boy sözcüğü eşleşmeyi bozmaz", () => {
    const lots = [lot({ id: "findik", title: "Fındık ezmesi 700 g" }), lot({ id: "corba", title: "Süzme mercimek çorbası" })];
    const r = matchByName(lines("Fıstık ezmesi 2 kutu\nSüzme mercimek çorbası büyük paket 1 adet\nKırmızı mercimek 1 paket"), lots, CATALOG);
    expect(r.map((m) => m.lotId)).toEqual([null, "corba", null]);
  });

  it("adı genel tek kayıt, o kaleme birden çok satır düşüyorsa hiçbirine verilmez", () => {
    const lots = [lot({ id: "genel" })];
    expect(matchByName(lines("Bulgur 1 paket\nMakarna 2 paket"), lots, CATALOG).map((m) => m.lotId)).toEqual([null, null]);
    expect(matchByName(lines("Makarna 2 paket"), lots, CATALOG)[0].lotId).toBe("genel");
  });

  it("bir kayıt iki satıra verilmez", () => {
    const r = matchByName(lines("Tuz 1 paket 09.2030\nTuz 2 paket 09.2031"), [lot({ id: "t", title: "Tuz", itemName: "Tuz", catalogItemId: "tuz" })], CATALOG);
    expect(r.map((m) => m.lotId)).toEqual(["t", null]);
    expect(r[1].catalogItemId).toBe("tuz");
  });
});

describe("miktar", () => {
  const q = (quantity: number | null, unit: string | null = null, pack: { size: number; unit: string } | null = null) => ({ quantity, unit, pack });
  it("kayıt ölçüyle tutuluyorsa paket sayısı çevrilir; boyut bilinmiyorsa kayıttaki kalır", () => {
    expect(quantityForLot(q(2, "paket"), lot({ quantity: 500, unit: "g", pack: { size: 0.5, unit: "kg" } }))).toEqual({ quantity: 1000, unit: "g", kept: false });
    expect(quantityForLot(q(2, "paket"), lot({ quantity: 500, unit: "g" }))).toEqual({ quantity: 500, unit: "g", kept: true });
    expect(quantityForLot(q(2, "kg"), lot({ quantity: 500, unit: "g" }))).toEqual({ quantity: 2000, unit: "g", kept: false });
  });
  it("adet ile paket: kalem adetle sayılıyorsa nottaki birim, yoksa kayıttaki", () => {
    expect(quantityForLot(q(20, "adet"), lot({ unit: "paket", countPack: true }))).toMatchObject({ quantity: 20, unit: "adet" });
    expect(quantityForLot(q(6, "adet"), lot({ unit: "paket" }))).toMatchObject({ quantity: 6, unit: "paket" });
    expect(quantityForLot(q(2, "paket"), lot({ unit: "adet" }))).toMatchObject({ quantity: 2, unit: "paket" });
    expect(quantityForLot(q(null), lot({ quantity: 4 }))).toMatchObject({ quantity: 4, unit: "adet" });
  });
  it("çoklu paket: kayıt içindekileri sayıyorsa çarpılır, paketi sayıyorsa çarpılmaz", () => {
    const tuna = { quantity: 3, unit: "adet", pack: { size: 400, unit: "g", whole: true as const }, inner: 5 };
    const can = { size: 80, unit: "g" };
    expect(quantityForLot(tuna, lot({ quantity: 15, unit: "kutu", pack: can }))).toEqual({ quantity: 15, unit: "kutu", kept: false, packs: { count: 3, inner: 5 } });
    // Boy bilindiğinde kayıttaki sayı değil boy belirler: 1 paket kaldıysa 5 kutu kalmıştır
    expect(quantityForLot({ ...tuna, quantity: 1 }, lot({ quantity: 40, unit: "kutu", pack: can }))).toMatchObject({ quantity: 5 });
    expect(quantityForLot(tuna, lot({ quantity: 12, unit: "paket", pack: { size: 0.4, unit: "kg" } }))).toEqual({ quantity: 3, unit: "paket", kept: false });
    expect(quantityForLot(tuna, lot({ quantity: 1200, unit: "g", pack: can }))).toEqual({ quantity: 1200, unit: "g", kept: false });

    const wafer = { quantity: 2, unit: "adet", pack: null, inner: 4 };
    expect(quantityForLot(wafer, lot({ quantity: 8, unit: "paket" }))).toMatchObject({ quantity: 8, unit: "paket" });
    expect(quantityForLot(wafer, lot({ quantity: 2, unit: "adet" }))).toEqual({ quantity: 2, unit: "adet", kept: false });
    expect(quantityForLot({ ...wafer, unit: "paket" }, lot({ quantity: 8, unit: "adet" }))).toMatchObject({ quantity: 8, unit: "adet" });
    expect(quantityForLot(wafer, lot({ quantity: 720, unit: "g", pack: { size: 90, unit: "g" } }))).toMatchObject({ quantity: 720, unit: "g" });
    expect(quantityForLot(wafer, lot({ quantity: 720, unit: "g", pack: { size: 360, unit: "g" } }))).toMatchObject({ quantity: 720, unit: "g" });
    expect(quantityForLot({ ...wafer, quantity: null, unit: null }, lot({ quantity: 8 }))).toMatchObject({ quantity: 8 });
    expect([quantityForNew(tuna), quantityForNew(wafer)]).toMatchObject([{ quantity: 1200, unit: "g" }, { quantity: 2, unit: "paket" }]);
  });
  it("ürün ayrı kayıtlardaysa toplam şişmez: miktarlar kalır, toplam tutuyorsa tarih hepsine yazılır", () => {
    const can = (id: string, over: Partial<PasteLot> = {}) => lot({ id, quantity: 5, unit: "kutu", pack: { size: 80, unit: "g" }, group: "a", ...over });
    const lots = [can("a"), can("b"), can("c"), can("d", { group: null })];
    const tuna = { quantity: 3, unit: "adet", pack: { size: 400, unit: "g", whole: true as const }, inner: 5 };
    const none = new Set<string>();
    expect(quantityForLots(tuna, lots[0], lots, none)).toEqual({ quantity: 5, unit: "kutu", kept: false, split: { others: ["b", "c"], total: 15, matches: true } });
    expect(quantityForLots({ ...tuna, quantity: null }, lots[0], lots, none).split?.matches).toBe(true);
    expect(quantityForLots({ ...tuna, quantity: 2 }, lots[0], lots, none)).toMatchObject({ quantity: 5, split: { total: 15, matches: false } });
    // Aynı üründen iki satır: öteki satırın kaydı sayılmaz; açıkta kayıt kalıyorsa hiçbirine karar verilmez
    expect(quantityForLots(tuna, lots[0], lots, new Set(["b", "c"]))).toMatchObject({ quantity: 15, packs: { count: 3, inner: 5 } });
    expect(quantityForLots(tuna, lots[0], lots, new Set(["b"])).split).toEqual({ others: ["c"], total: 10, matches: false });
    expect(quantityForLots(tuna, lots[3], lots, none).split).toBeUndefined();
  });
  it("yeni kayıt", () => {
    expect(quantityForNew(q(2, "adet", { size: 5, unit: "L" }))).toMatchObject({ quantity: 10, unit: "L" });
    expect(quantityForNew(q(null))).toMatchObject({ quantity: 1, unit: "adet" });
  });
});

it("yedek eşleştirmede paket yazısı ürünü ayırt etmez", () => {
  const { lines } = parsePaste("Örnek gofret 2 adet 4’lü avantaj paketi skt 16.11.2027", TODAY);
  expect(matchByName(lines, [lot({ id: "g", title: "Örnek Gofret", quantity: 8 })], CATALOG)[0].lotId).toBe("g");
});

it("kayıt notundan yalnızca belge satırı alınır", () => {
  expect(receiptTextOf("Fiş (Migros): SU 5L")).toBe("SU 5L");
  expect(receiptTextOf("Fatura: Etimek 200 g")).toBe("Etimek 200 g");
  expect(receiptTextOf("Annemin tansiyon ilacının yanında")).toBeNull();
  expect(receiptTextOf(null)).toBeNull();
});

describe("matchPaste", () => {
  const fake = (response: Record<string, unknown>) => {
    const parse = vi.fn<(params: unknown, opts?: unknown) => Promise<unknown>>(async () => ({ model: LABEL_MODEL, stop_reason: "end_turn", usage: { input_tokens: 10, output_tokens: 5 }, ...response }));
    return { client: { beta: { messages: { parse } } } as unknown as Anthropic, parse };
  };
  const lots = [lot({ id: "a", title: "Etimek" }), lot({ id: "b", receiptText: "UNİBABY 2Lİ" })];
  const row = (line: number, stockIndex: number | null, catalogIndex: number | null = null) => ({ line, stockIndex, catalogIndex, category: "Gıda" });

  it("geçersiz numara, yinelenen kayıt ve eksik satır güvenli sonuca döner; tarih modelden gelmez", async () => {
    const { client, parse } = fake({ parsed_output: { rows: [row(0, 0), row(1, 0), row(2, 99, 50), row(7, 1)] } });
    const r = await matchPaste({ lines: lines("Etimek 4 adet skt 15.09.2027\nEtimek 1 adet\nTuz 1 paket\nUnibaby 2 paket"), lots, catalog: CATALOG, today: TODAY, client });
    expect(r.matches).toEqual([
      { lotId: "a", catalogItemId: "kuru", category: "Gıda" },
      { lotId: null, catalogItemId: "kuru", category: "Gıda" },
      // Kalem numarası geçersiz ama ad katalogdakiyle aynı
      { lotId: null, catalogItemId: "tuz", category: "Gıda" },
      { lotId: null, catalogItemId: null, category: "Gıda" },
    ]);
    const sent = JSON.stringify(parse.mock.calls[0][0]);
    expect(sent).toContain("receipt text: UNİBABY 2Lİ");
    expect(sent).toContain("0. Etimek | 4 adet | 2027-09-15");
    expect(sent).not.toContain("fallbacks");
  });

  it("yarım ya da reddedilen yanıt hata verir", async () => {
    const input = { lines: lines("Etimek 4 adet"), lots, catalog: CATALOG, today: TODAY };
    await expect(matchPaste({ ...input, client: fake({ stop_reason: "max_tokens", parsed_output: null }).client })).rejects.toBeInstanceOf(LabelReadError);
    await expect(matchPaste({ ...input, client: fake({ stop_reason: "refusal", parsed_output: null }).client })).rejects.toBeInstanceOf(LabelReadError);
  });
});
