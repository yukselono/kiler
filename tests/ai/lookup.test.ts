/** Fişteki ürünün marketteki karşılığı (SPEC §5.15): istek biçimi, uydurma adresin atılması ve satıra uygulanması. */
import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it, vi } from "vitest";
import { LabelReadError } from "@/lib/ai/label";
import { LOOKUP_MODEL, type LookupOutput, lookupProducts } from "@/lib/ai/lookup";
import type { ReceiptLine } from "@/lib/receipt/lines";
import { applyCandidate, detectMarket, fitsPrintedSize, type LookupCandidate, lookupQuestion, questionKey } from "@/lib/receipt/lookup";

const URL_TON = "https://www.migros.com.tr/ornek-fume-ton-6-x-75-g-p-1";
const TON: LookupCandidate = { name: "Füme ton balığı", brand: "Örnek", units: 6, kind: "kutu", size: 75, sizeUnit: "g", kcalPer100: 193, price: 324.95, url: URL_TON };
const line = (over: Partial<ReceiptLine> = {}): ReceiptLine => ({
  text: "ORNEK FUME TON", name: "Füme ton balığı", brand: "Örnek", count: 1, packSize: null, packUnit: null, totalPrice: 324.95, catalogItemId: null, category: "Gıda", ...over,
});
const row = (index: number, candidates: LookupCandidate[] = [TON], sure = true) => ({ index, sure, candidates });
const reply = (out: LookupOutput | string, urls: string[] = [URL_TON], stop = "end_turn") => ({
  model: LOOKUP_MODEL,
  stop_reason: stop,
  usage: { input_tokens: 100, output_tokens: 10 },
  content: [
    { type: "text", text: "Arıyorum." },
    { type: "web_search_tool_result", tool_use_id: "x", content: urls.map((url) => ({ type: "web_search_result", url, title: "t" })) },
    ...(stop === "end_turn" ? [{ type: "text", text: typeof out === "string" ? out : JSON.stringify(out) }] : []),
  ],
});
const fake = (create: ReturnType<typeof vi.fn>) => ({ beta: { messages: { create } } }) as unknown as Anthropic;

describe("detectMarket", () => {
  it("fişteki mağaza adından marketi tanır, bilinmeyeni bütün internete bırakır", () => {
    expect(detectMarket("5M MİGROS TİCARET A.Ş.")).toBe("migros");
    expect(detectMarket("ŞOK Marketler")).toBe("sok");
    expect(detectMarket("A 101 Yeni Mağazacılık")).toBe("a101");
    expect(detectMarket("CarrefourSA")).toBe("carrefoursa");
    expect(detectMarket("Soku Bakkaliye")).toBe("hepsi");
    expect(detectMarket(null)).toBe("hepsi");
  });
});

describe("applyCandidate", () => {
  it("çoklu paketi kaplara ayırır, kalori kap başınadır", () => {
    expect(applyCandidate(line({ count: 2, totalPrice: 649.9 }), TON)).toMatchObject({ quantity: 12, unit: "kutu", product: { packSize: 75, packUnit: "g", kcalPerPack: 145, url: URL_TON } });
  });
  it("adındaki 4X1 L adet sanıldıysa fiyat düzeltir", () => {
    const milk: LookupCandidate = { ...TON, name: "Süt", units: 4, size: 1, sizeUnit: "L", kcalPer100: 60, price: 336.95 };
    expect(applyCandidate(line({ count: 4, totalPrice: 336.95 }), milk)).toMatchObject({ quantity: 4, product: { packSize: 1, packUnit: "L", kcalPerPack: 600 } });
    expect(applyCandidate(line({ count: 4, totalPrice: 1347.8 }), milk).quantity).toBe(16);
  });
  it("gıda olmayan sayılı üründe içindekiler, gıdada paket sayılır", () => {
    const tablets: LookupCandidate = { ...TON, units: 1, kind: "paket", size: 60, sizeUnit: "adet", kcalPer100: null };
    expect(applyCandidate(line({ category: "Hijyen" }), tablets)).toMatchObject({ quantity: 60, unit: "adet" });
    expect(applyCandidate(line(), tablets)).toMatchObject({ quantity: 1, unit: "paket", product: { packSize: null } });
  });
  it("fişte yazan boyutla çelişen aday uymaz", () => {
    const biscuit = { units: 3, size: 131, sizeUnit: "g" as const };
    expect(fitsPrintedSize(biscuit, { packSize: 393, packUnit: "g" })).toBe(true);
    expect(fitsPrintedSize(biscuit, { packSize: 131, packUnit: "g" })).toBe(true);
    expect(fitsPrintedSize(biscuit, { packSize: 1, packUnit: "kg" })).toBe(false);
    expect(fitsPrintedSize(biscuit, { packSize: null, packUnit: null })).toBe(true);
  });
  it("aynı yazılı ve fiyatlı satırlar aynı sorudur", () => {
    expect(lookupQuestion(line({ count: 3, totalPrice: 284.85 })).unitPrice).toBe(94.95);
    expect(questionKey(lookupQuestion(line()))).toBe(questionKey(lookupQuestion(line({ text: "Örnek Füme Ton" }))));
  });
});

describe("lookupProducts", () => {
  const q = lookupQuestion(line());

  it("Sonnet 5.5 ile yalnızca seçilen marketin sitesinde arar", async () => {
    const create = vi.fn().mockResolvedValue(reply({ rows: [row(0)] }));
    const r = await lookupProducts({ questions: [q], market: "migros", store: "Migros", client: fake(create) });
    expect(r).toMatchObject({ failed: 0, results: [{ sure: true, candidates: [TON] }], usage: { inputTokens: 100, outputTokens: 10 } });
    const req = create.mock.calls[0][0];
    expect(req).toMatchObject({ model: "claude-sonnet-5-5", tools: [{ type: "web_search_20250305", allowed_domains: ["migros.com.tr"] }] });
    expect(req.messages[0].content).toContain("price: 324.95 TL");
    await lookupProducts({ questions: [q], market: "hepsi", store: "Köşe Market", client: fake(create) });
    expect(create.mock.calls[1][0].tools[0]).not.toHaveProperty("allowed_domains");
  });

  it("arama sonuçlarında olmayan sayfayı ve akla yatmayan boyutu atar; ilk aday düşerse kesin sayılmaz", async () => {
    const made = { ...TON, url: "https://www.migros.com.tr/uydurma-p-9" };
    const create = vi.fn().mockResolvedValue(reply({ rows: [row(0, [made, { ...TON, size: 0 }, { ...TON, kcalPer100: 1900, url: `${URL_TON}/?ref=1` }])] }));
    const r = await lookupProducts({ questions: [q], market: "migros", store: null, client: fake(create) });
    expect(r.results[0]).toEqual({ sure: false, candidates: [{ ...TON, kcalPer100: null }] });
  });

  it("duraklayan aramayı sürdürür, önceki turun sayfalarını tanır", async () => {
    const create = vi.fn().mockResolvedValueOnce(reply("", [URL_TON], "pause_turn")).mockResolvedValueOnce(reply({ rows: [row(0)] }, []));
    const r = await lookupProducts({ questions: [q], market: "migros", store: null, client: fake(create) });
    expect(r.results[0].candidates).toHaveLength(1);
    expect(create.mock.calls[1][0].messages.at(-1).role).toBe("assistant");
  });

  it("bir grubun hatası ötekileri düşürmez; hepsi hata alırsa fırlatır", async () => {
    const questions = Array.from({ length: 4 }, (_, i) => ({ ...q, text: `ÜRÜN ${i}` }));
    const create = vi.fn().mockImplementation(async (req: { messages: { content: string }[] }) => reply(req.messages[0].content.includes("ÜRÜN 3") ? "bozuk" : { rows: [row(0), row(2)] }));
    const r = await lookupProducts({ questions, market: "migros", store: null, client: fake(create) });
    expect(r.failed).toBe(1);
    expect(r.results.map((x) => x.candidates.length)).toEqual([1, 0, 1, 0]);
    await expect(lookupProducts({ questions: [questions[3]], market: "migros", store: null, client: fake(create) })).rejects.toBeInstanceOf(LabelReadError);
  });
});
