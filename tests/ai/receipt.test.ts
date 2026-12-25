/** Fişten okuma (SPEC §5.15): model çıktısının doğrulanması, istek biçimi ve satır miktarı. */
import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it, vi } from "vitest";
import { LABEL_MODEL, type LabelCatalogItem, LabelReadError } from "@/lib/ai/label";
import { readReceipt, type ReceiptOutput, toReceiptReading } from "@/lib/ai/receipt";
import { receiptLineQuantity } from "@/lib/receipt/lines";

const TODAY = "2026-12-14";
const CATALOG: LabelCatalogItem[] = [
  { id: "00000000-0000-4000-8000-000000000001", name: "İçme suyu", category: "Su" },
  { id: "00000000-0000-4000-8000-000000000002", name: "Nohut konservesi", category: "Gıda" },
];

type Line = ReceiptOutput["lines"][number];
const line = (over: Partial<Line>): Line => ({
  text: "SU 5L",
  name: "İçme suyu",
  unclear: false,
  brand: null,
  count: null,
  packSize: null,
  packUnit: null,
  totalPrice: null,
  catalogIndex: null,
  category: "Gıda",
  ...over,
});
const out = (over: Partial<ReceiptOutput>): ReceiptOutput => ({
  isReceipt: true,
  store: "Migros",
  purchaseYear: 2026,
  purchaseMonth: 12,
  purchaseDay: 13,
  lines: [],
  note: null,
  ...over,
});

describe("toReceiptReading", () => {
  it("model kalemi bulamasa da adı birebir uyan katalog kalemi seçilir, başka ürün seçilmez", () => {
    const catalog: LabelCatalogItem[] = [...CATALOG, { id: "00000000-0000-4000-8000-000000000003", slug: "kedi-kumu", name: "Acil tuvalet: topaklaşan kedi kumu", category: "Hijyen" }];
    const r = toReceiptReading(out({ lines: [line({ name: "Kedi kumu", category: "Hijyen" }), line({ name: "Kedi şampuanı", category: "Hijyen" })] }), catalog, TODAY);
    expect(r.lines.map((l) => l.catalogItemId)).toEqual([catalog[2].id, null]);
  });

  it("alış tarihini doğrular: gelecekteki, iki yıldan eski ya da geçersiz tarih atılır", () => {
    expect(toReceiptReading(out({}), CATALOG, TODAY).purchasedOn).toBe("2026-12-13");
    expect(toReceiptReading(out({ purchaseDay: 15 }), CATALOG, TODAY).purchasedOn).toBeNull();
    expect(toReceiptReading(out({ purchaseYear: 2024, purchaseMonth: 1, purchaseDay: 1 }), CATALOG, TODAY).purchasedOn).toBeNull();
    expect(toReceiptReading(out({ purchaseMonth: 2, purchaseDay: 30 }), CATALOG, TODAY).purchasedOn).toBeNull();
    expect(toReceiptReading(out({ purchaseDay: null }), CATALOG, TODAY).purchasedOn).toBeNull();
  });

  it("satırları temizler: kalem eşleşir, adet tam sayı değilse 1, boyutsuz birim atılır, yazısız satır geçilir", () => {
    const r = toReceiptReading(
      out({
        store: "  Migros   Jet ",
        lines: [
          line({ text: "SU 5L", count: 2, packSize: 5, packUnit: "L", totalPrice: 59.9, catalogIndex: 0, category: "Su" }),
          line({ text: "DOMATES", name: "Domates", count: 0.742, packSize: null, packUnit: "kg", totalPrice: 66.7, catalogIndex: 7 }),
          line({ text: "   ", name: null }),
          line({ text: "NOHUT 400G", name: "Nohut konservesi", brand: "Tat", count: -1, packSize: 400, packUnit: "g", totalPrice: -5, catalogIndex: 1 }),
        ],
      }),
      CATALOG,
      TODAY,
    );
    expect(r.store).toBe("Migros Jet");
    expect(r.lines).toEqual([
      { text: "SU 5L", name: "İçme suyu", brand: null, count: 2, packSize: 5, packUnit: "L", totalPrice: 59.9, catalogItemId: CATALOG[0].id, category: "Su" },
      { text: "DOMATES", name: "Domates", brand: null, count: 1, packSize: null, packUnit: null, totalPrice: 66.7, catalogItemId: null, category: "Gıda" },
      { text: "NOHUT 400G", name: "Nohut konservesi", brand: "Tat", count: 1, packSize: 400, packUnit: "g", totalPrice: null, catalogItemId: CATALOG[1].id, category: "Gıda" },
    ]);
  });

  it("ne olduğu yazmayan satır işaretlenir", () => {
    const r = toReceiptReading(out({ lines: [line({ text: "ORNEK GOLD SERISI", name: "Örnek Gold Serisi", unclear: true }), line({})] }), CATALOG, TODAY);
    expect(r.lines.map((l) => [l.name, l.unclear])).toEqual([["Örnek Gold Serisi", true], ["İçme suyu", undefined]]);
  });

  it("satır miktarı: boyut biliniyorsa adet × boyut, yoksa adet", () => {
    expect(receiptLineQuantity({ count: 2, packSize: 5, packUnit: "L" })).toEqual({ quantity: 10, unit: "L" });
    expect(receiptLineQuantity({ count: 1, packSize: 0.742, packUnit: "kg" })).toEqual({ quantity: 0.742, unit: "kg" });
    expect(receiptLineQuantity({ count: 3, packSize: null, packUnit: null })).toEqual({ quantity: 3, unit: "adet" });
  });
});

function fakeClient(response: Record<string, unknown>) {
  const parse = vi.fn<(params: unknown, opts?: unknown) => Promise<unknown>>(async () => ({
    model: LABEL_MODEL,
    usage: { input_tokens: 3000, output_tokens: 900, cache_creation_input_tokens: 0, cache_read_input_tokens: 500 },
    ...response,
  }));
  return { client: { beta: { messages: { parse } } } as unknown as Anthropic, parse };
}

describe("readReceipt", () => {
  const images = [
    { mediaType: "image/jpeg" as const, data: "QUJD" },
    { mediaType: "image/jpeg" as const, data: "REVG" },
  ];

  it("Haiku 5.5'i yapılandırılmış çıktıyla çağırır; parçalı fişi tek fiş olarak okutur", async () => {
    const { client, parse } = fakeClient({ stop_reason: "end_turn", parsed_output: out({ lines: [line({ catalogIndex: 0, count: 2 })] }) });
    const res = await readReceipt({ images, catalog: CATALOG, today: TODAY, client });
    expect(res.reading.lines[0]).toMatchObject({ catalogItemId: CATALOG[0].id, count: 2 });
    expect(res).toMatchObject({ model: LABEL_MODEL, inputTokens: 3500, outputTokens: 900 });

    const [params, opts] = parse.mock.calls[0] as [Record<string, unknown>, Record<string, unknown>];
    expect(params).toMatchObject({ model: "claude-haiku-5-5", output_config: { effort: "medium" } });
    expect(params).not.toHaveProperty("fallbacks");
    expect(params).not.toHaveProperty("temperature");
    const content = (params.messages as { content: Record<string, unknown>[] }[])[0].content;
    expect(content[0]).toMatchObject({ type: "text", cache_control: { type: "ephemeral" } });
    expect(content.filter((c) => c.type === "image")).toHaveLength(2);
    expect(content.at(-1)).toMatchObject({ type: "text", text: expect.stringContaining("parts of one receipt") });
    expect(opts).toMatchObject({ maxRetries: 1 });
  });

  it("PDF fatura tek belge olarak gider, fotoğraf eklenmez", async () => {
    const { client, parse } = fakeClient({ stop_reason: "end_turn", parsed_output: out({ lines: [line({ catalogIndex: 0, count: 4 })] }) });
    await readReceipt({ images: [], pdf: "JVBERi0=", catalog: CATALOG, today: TODAY, client });
    const [params] = parse.mock.calls[0] as [Record<string, unknown>];
    const content = (params.messages as { content: Record<string, unknown>[] }[])[0].content;
    expect(content.slice(1)).toEqual([
      { type: "document", source: { type: "base64", media_type: "application/pdf", data: "JVBERi0=" } },
      { type: "text", text: "This PDF is one invoice or receipt. Read it." },
    ]);
    expect(params.system).toContain("Never put the buyer's name");
  });

  it("ret ve yarım çıktı LabelReadError olur (belirteçler kaydedilsin diye)", async () => {
    const refused = fakeClient({ stop_reason: "refusal", parsed_output: null });
    await expect(readReceipt({ images, catalog: CATALOG, today: TODAY, client: refused.client })).rejects.toBeInstanceOf(LabelReadError);
    const cut = fakeClient({ stop_reason: "max_tokens", parsed_output: null });
    await expect(readReceipt({ images, catalog: CATALOG, today: TODAY, client: cut.client })).rejects.toMatchObject({ code: "incomplete" });
  });
});
