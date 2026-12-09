/** İstemci barkod araması (AC-TOUR-03): cihazdaki ürün anında, yoksa sunucu; çevrimdışıysa elle giriş. */
import "fake-indexeddb/auto";
import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { BarcodeLookupResult } from "@/lib/barcode/types";
import { lookupBarcodeClient } from "@/lib/offline/barcode";
import type { OfflineProduct } from "@/lib/offline/db";
import { newOfflineDb } from "./helpers";

const HH = randomUUID();

function product(p: Partial<OfflineProduct> & Pick<OfflineProduct, "barcode" | "name">): OfflineProduct {
  return {
    id: randomUUID(),
    catalogItemId: randomUUID(),
    householdId: HH,
    brand: null,
    packSize: null,
    packUnit: null,
    imageUrl: null,
    source: "manual",
    updatedAt: new Date().toISOString(),
    ...p,
  };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("lookupBarcodeClient", () => {
  it("cihazdaki ürün ağa gitmeden ve 1 sn içinde bulunur", async () => {
    const db = newOfflineDb();
    const p = product({ barcode: "8690000000017", name: "Ton Balığı", brand: "Dardanel", packSize: 160, packUnit: "g" });
    await db.products.put(p);
    const fetchImpl = vi.fn();
    const started = performance.now();
    const res = await lookupBarcodeClient(db, HH, "8690000000017", { online: true, fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(performance.now() - started).toBeLessThan(1_000);
    expect(res).toMatchObject({ source: "local", product: { productId: p.id, catalogItemId: p.catalogItemId, name: "Ton Balığı", packSize: 160 } });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("UPC-A/EAN-13 eşdeğer; hanenin kaydı genel kayıttan önce", async () => {
    const db = newOfflineDb();
    await db.products.bulkPut([
      product({ barcode: "0036000291452", name: "Genel", householdId: null, updatedAt: new Date(Date.now() + 60_000).toISOString() }),
      product({ barcode: "036000291452", name: "Bizim" }),
    ]);
    const res = await lookupBarcodeClient(db, HH, "0036000291452", { online: false });
    expect(res).toMatchObject({ source: "local", product: { name: "Bizim" } });
  });

  it("çevrimdışı ve cihazda yoksa elle giriş (offline: true); ağa gidilmez", async () => {
    const db = newOfflineDb();
    const fetchImpl = vi.fn();
    expect(await lookupBarcodeClient(db, HH, "8690000000024", { online: false, fetchImpl: fetchImpl as unknown as typeof fetch })).toEqual({
      source: "none",
      product: null,
      offline: true,
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("çevrimiçiyse sunucuya hane parametresiyle sorar", async () => {
    const db = newOfflineDb();
    const body: BarcodeLookupResult = {
      source: "openfoodfacts",
      product: { barcode: "8690000000031", name: "Nohut", brand: "Burcu", quantityText: "800 g", packSize: 800, packUnit: "g", imageUrl: null, categories: ["en:chickpeas"] },
    };
    const fetchImpl = vi.fn<typeof fetch>(async () => json(body));
    expect(await lookupBarcodeClient(db, HH, "8690000000031", { online: true, fetchImpl })).toEqual(body);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe(`/api/barcode/8690000000031?hane=${HH}`);
    expect(init).toMatchObject({ credentials: "same-origin", cache: "no-store" });
  });

  it("sunucudaki (cihaza inmemiş) yerel ürün cihaza kopyalanır; sonra çevrimdışı da bulunur", async () => {
    const db = newOfflineDb();
    const productId = randomUUID();
    const catalogItemId = randomUUID();
    const body: BarcodeLookupResult = {
      source: "local",
      product: { barcode: "8690000000048", name: "Pirinç", brand: "Yayla", quantityText: null, packSize: 1, packUnit: "kg", imageUrl: null, categories: [], productId, catalogItemId },
    };
    await lookupBarcodeClient(db, HH, "8690000000048", { online: true, fetchImpl: (async () => json(body)) as typeof fetch });
    expect(await db.products.get(productId)).toMatchObject({ householdId: HH, catalogItemId, name: "Pirinç", barcode: "8690000000048", updatedAt: new Date(0).toISOString() });
    expect(await lookupBarcodeClient(db, HH, "8690000000048", { online: false })).toMatchObject({ source: "local", product: { productId, name: "Pirinç" } });
  });

  it("sunucu hatası, Open Food Facts kesintisi ya da ağ hatası → elle giriş", async () => {
    const db = newOfflineDb();
    const run = (f: () => Promise<Response>) => lookupBarcodeClient(db, HH, "8690000000055", { online: true, fetchImpl: f as typeof fetch });
    const offline = { source: "none", product: null, offline: true };
    expect(await run(async () => json({ error: "Sunucu hatası" }, 500))).toEqual(offline);
    expect(await run(async () => json({ source: "none", product: null, error: "off_unavailable" }))).toEqual(offline);
    expect(await run(async () => Promise.reject(new TypeError("Failed to fetch")))).toEqual(offline);
    // Bilinmeyen barkod (sunucu kesin "yok" dedi): elle giriş, ama çevrimdışı değil
    expect(await run(async () => json({ source: "none", product: null }))).toEqual({ source: "none", product: null });
  });
});
