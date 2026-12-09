import { describe, expect, it, vi } from "vitest";
import { fetchOffProduct, OFF_FIELDS, offProductUrl, parseOffProduct } from "@/lib/barcode/openfoodfacts";
import { env } from "@/lib/env";

const EAN = "8690000000001";
const IMAGE = "https://images.openfoodfacts.org/images/products/869/000/000/0001/front_tr.3.200.jpg";

const RAW = {
  code: EAN,
  product_name_tr: "Ton Balığı  Ayçiçek Yağlı ",
  product_name: "Tuna in sunflower oil",
  brands: "Dardanel, Dardanel Önentaş",
  quantity: "4 x 80 g",
  image_front_small_url: "http://evil.example/x.jpg",
  image_small_url: IMAGE,
  categories_tags: ["en:canned-foods", "en:fishes", "en:canned-tunas", 42],
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("parseOffProduct", () => {
  it("Türkçe adı, ilk markayı, paket boyutunu, izinli görseli ve kategorileri alır", () => {
    expect(parseOffProduct(EAN, RAW)).toEqual({
      barcode: EAN,
      name: "Ton Balığı Ayçiçek Yağlı",
      brand: "Dardanel",
      quantityText: "4 x 80 g",
      packSize: 320,
      packUnit: "g",
      imageUrl: IMAGE,
      categories: ["en:canned-foods", "en:fishes", "en:canned-tunas"],
      kcalPerPack: null,
    });
  });

  it("paket kalorisi: energy-kcal_100g × paket / 100", () => {
    const p = parseOffProduct(EAN, { ...RAW, nutriments: { "energy-kcal_100g": 198, "energy-kj_100g": 828 } });
    expect(p?.kcalPerPack).toBe(634); // 198 × 320 / 100 = 633,6
  });

  it("Türkçe ad yoksa genel ada, miktar metni yoksa sayısal alanlara düşer", () => {
    const p = parseOffProduct(EAN, { product_name: "Doğal Kaynak Suyu", quantity: "", product_quantity: "5000", product_quantity_unit: "ml" });
    expect(p).toMatchObject({ name: "Doğal Kaynak Suyu", brand: null, packSize: 5000, packUnit: "ml", imageUrl: null, categories: [] });
  });

  it("uzun adları kısaltır, en çok 20 kategori tutar", () => {
    const p = parseOffProduct(EAN, { product_name: "A".repeat(300), categories_tags: Array.from({ length: 30 }, (_, i) => `en:c${i}`) });
    expect(p?.name).toHaveLength(120);
    expect(p?.name?.endsWith("…")).toBe(true);
    expect(p?.categories).toHaveLength(20);
  });

  it("ad, marka ve paket yoksa null", () => {
    expect(parseOffProduct(EAN, {})).toBeNull();
    expect(parseOffProduct(EAN, null)).toBeNull();
    expect(parseOffProduct(EAN, "ürün")).toBeNull();
    expect(parseOffProduct(EAN, { image_url: IMAGE, product_name: "   " })).toBeNull();
  });
});

describe("fetchOffProduct", () => {
  it("v2 ürün adresine alan listesi, User-Agent, zaman aşımı sinyali ve no-store ile gider", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => json({ status: 1, product: RAW }));
    const res = await fetchOffProduct(EAN, { fetchImpl, userAgent: "KilerTest/1.0" });
    expect(res).toMatchObject({ status: "found", product: { name: "Ton Balığı Ayçiçek Yağlı", packSize: 320 } });
    const [url, init] = fetchImpl.mock.calls[0];
    expect(String(url)).toBe(offProductUrl(EAN));
    expect(new URL(String(url)).pathname).toBe(`/api/v2/product/${EAN}`);
    expect(new URL(String(url)).searchParams.get("fields")?.split(",")).toEqual([...OFF_FIELDS]);
    expect(init?.headers).toMatchObject({ "User-Agent": "KilerTest/1.0", Accept: "application/json" });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    expect(init?.cache).toBe("no-store");
  });

  it("varsayılan User-Agent ortam ayarından gelir", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => json({ status: 1, product: RAW }));
    await fetchOffProduct(EAN, { fetchImpl });
    expect(fetchImpl.mock.calls[0][1]?.headers).toMatchObject({ "User-Agent": env.offUserAgent });
  });

  it("bulunamadı: 404, status 0 ya da işe yarar bilgi yok", async () => {
    const run = (r: Response) => fetchOffProduct(EAN, { fetchImpl: (async () => r) as typeof fetch });
    expect(await run(json({ status: 0, status_verbose: "product not found" }, 404))).toEqual({ status: "not_found" });
    expect(await run(json({ status: 0, status_verbose: "product not found" }))).toEqual({ status: "not_found" });
    expect(await run(json({ status: 1, product: { code: EAN } }))).toEqual({ status: "not_found" });
  });

  it("geçici hatalar `error` döner (önbelleğe yazılmasın diye)", async () => {
    const run = (f: () => Promise<Response>) => fetchOffProduct(EAN, { fetchImpl: f as typeof fetch });
    expect(await run(async () => json({}, 503))).toEqual({ status: "error", error: "http_503" });
    expect(await run(async () => new Response("<html>bakım</html>", { status: 200 }))).toEqual({ status: "error", error: "invalid_json" });
    expect(await run(async () => Promise.reject(new TypeError("fetch failed")))).toEqual({ status: "error", error: "TypeError" });
  });

  it("zaman aşımında istek iptal edilir", async () => {
    const hanging = ((_url: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
      })) as typeof fetch;
    const started = Date.now();
    const res = await fetchOffProduct(EAN, { fetchImpl: hanging, timeoutMs: 40 });
    expect(res).toEqual({ status: "error", error: "TimeoutError" });
    expect(Date.now() - started).toBeLessThan(2_000);
  });
});
