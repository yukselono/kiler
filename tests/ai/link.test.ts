/** Ürün sayfasını okuma (SPEC §5.22): istek biçimi, hafızadan gelen bilginin reddi ve değerlerin doğrulanması. */
import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it, vi } from "vitest";
import { LINK_MODEL, type LinkOutput, readProductLink } from "@/lib/ai/link";

const URL_PAGE = "https://www.migros.com.tr/ornek-hurma-ezmesi-285-g-p-1";
const OTHER = "https://www.ornekmarket.com/hurma-ezmesi-285-g";
const CATALOG = [
  { id: "00000000-0000-4000-8000-000000000001", name: "İçme suyu", category: "Su" },
  { id: "00000000-0000-4000-8000-000000000002", name: "Enerjisi yoğun gıda", category: "Gıda" },
];
const OUT: LinkOutput = {
  isProduct: true, foundOn: null, name: "Hurma  ezmesi", brand: "Örnek", units: 1, kind: "kutu", size: 285, sizeUnit: "g", kcalPer100: 287, price: null, catalogIndex: 1, category: "Gıda",
};
const reply = (out: Partial<LinkOutput>, page: "ok" | "hata", found: string[] = []) => ({
  model: LINK_MODEL,
  stop_reason: "end_turn",
  usage: { input_tokens: 100, output_tokens: 10 },
  content: [
    {
      type: "web_fetch_tool_result",
      tool_use_id: "f",
      content: page === "ok" ? { type: "web_fetch_result", url: URL_PAGE, content: {} } : { type: "web_fetch_tool_result_error", error_code: "url_not_accessible" },
    },
    { type: "web_search_tool_result", tool_use_id: "s", content: found.map((url) => ({ type: "web_search_result", url, title: "t" })) },
    { type: "text", text: JSON.stringify({ ...OUT, ...out }) },
  ],
});
const read = (...r: Parameters<typeof reply>) => {
  const create = vi.fn().mockResolvedValue(reply(...r));
  return { create, result: readProductLink({ url: URL_PAGE, catalog: CATALOG, client: { beta: { messages: { create } } } as unknown as Anthropic }) };
};

describe("readProductLink", () => {
  it("yalnızca verilen adresi açtırır, sayfadaki bilgiyi kalemle eşler", async () => {
    const { create, result } = read({}, "ok");
    expect(await result).toEqual({
      product: { name: "Hurma ezmesi", brand: "Örnek", units: 1, kind: "kutu", size: 285, sizeUnit: "g", kcalPer100: 287, price: null, url: URL_PAGE, category: "Gıda", catalogItemId: CATALOG[1].id, foundOn: null },
      usage: { model: LINK_MODEL, inputTokens: 100, outputTokens: 10 },
    });
    const req = create.mock.calls[0][0];
    expect(req.tools[0]).toMatchObject({ name: "web_fetch", url_sources: { server_tool_results: { type: "none" } } });
    // Alıntı açık olsa yapılandırılmış yanıtla birlikte 400 döner
    expect(req.tools[0]).not.toHaveProperty("citations");
    expect(req.messages[0].content).toContain(`Product page: ${URL_PAGE}`);
  });

  it("sayfa açılamadıysa yalnızca aramada gerçekten çıkan sayfaya dayanan bilgi kabul edilir", async () => {
    expect((await read({}, "hata").result).product).toBeNull();
    expect((await read({ foundOn: OTHER }, "hata", []).result).product).toBeNull();
    expect((await read({ foundOn: `${OTHER}/?ref=1` }, "hata", [OTHER]).result).product).toMatchObject({ url: URL_PAGE, foundOn: OTHER });
    // Sayfa açılsa da başka kaynak gösteriliyorsa o kaynak aramada olmalı
    expect((await read({ foundOn: OTHER }, "ok", []).result).product).toBeNull();
  });

  it("ürün olmayan sayfayı ve akla yatmayan değerleri atar", async () => {
    expect((await read({ isProduct: false }, "ok").result).product).toBeNull();
    expect((await read({ kcalPer100: 1201, size: 900, sizeUnit: "kg", units: 0, catalogIndex: 9 }, "ok").result).product).toMatchObject({
      kcalPer100: null, size: null, sizeUnit: null, units: 1, catalogItemId: null,
    });
  });
});
