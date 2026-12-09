/** Sunucu barkod araması: yerel ürün → barcode_cache (bulunan 30 gün, bulunamadı 7 gün) → Open Food Facts. PGlite ile. */
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { BARCODE_CACHE_MAX_AGE_MS, BARCODE_NEGATIVE_CACHE_MAX_AGE_MS, findLocalProduct, lookupBarcode } from "@/lib/barcode/lookup";
import type { OffFetchResult } from "@/lib/barcode/openfoodfacts";
import type { BarcodeProduct } from "@/lib/barcode/types";
import type { Db } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";
import { createTestDb, type Seed, seedHousehold } from "../sync/db";

let db: Db;
let close: () => Promise<void>;
let seed: Seed;
const DAY = 86_400_000;

beforeAll(async () => {
  const t = await createTestDb();
  db = t.db;
  close = () => t.client.close();
  seed = await seedHousehold(db);
});
afterAll(async () => close());

/** Kontrol haneli GTIN (gövde 11 → UPC-A, 12 → EAN-13). */
function withCheck(body: string): string {
  const sum = [...body].reduce((s, d, i) => s + Number(d) * ((body.length - 1 - i) % 2 === 0 ? 3 : 1), 0);
  return `${body}${(10 - (sum % 10)) % 10}`;
}
let seq = 0;
const ean = () => withCheck(`869${String(++seq).padStart(9, "0")}`);
const upc = () => withCheck(`07${String(++seq).padStart(9, "0")}`);

function offProduct(code: string, name = "Nohut Konservesi"): BarcodeProduct {
  return { barcode: code, name, brand: "Burcu", quantityText: "800 g", packSize: 800, packUnit: "g", imageUrl: null, categories: ["en:chickpeas"] };
}
const offFound = (name?: string) => vi.fn(async (code: string): Promise<OffFetchResult> => ({ status: "found", product: offProduct(code, name) }));
const offNotFound = () => vi.fn<(code: string) => Promise<OffFetchResult>>(async () => ({ status: "not_found" }));
const offDown = () => vi.fn<(code: string) => Promise<OffFetchResult>>(async () => ({ status: "error", error: "TimeoutError" }));

async function cacheRow(code: string) {
  const [row] = await db.select().from(schema.barcodeCache).where(eq(schema.barcodeCache.ean, code));
  return row;
}

describe("lookupBarcode", () => {
  it("hanenin ürünü yerelden gelir; Open Food Facts'e gidilmez", async () => {
    const code = ean();
    const [p] = await db
      .insert(schema.product)
      .values({ householdId: seed.household.id, catalogItemId: seed.items.konserve.id, name: "Ev nohudu", brand: "Bizim", barcode: code, packSize: 400, packUnit: "g" })
      .returning();
    const fetchOff = offFound();
    const res = await lookupBarcode(db, seed.household.id, code, { fetchOff });
    expect(res).toEqual({
      source: "local",
      product: expect.objectContaining({ productId: p.id, catalogItemId: seed.items.konserve.id, name: "Ev nohudu", brand: "Bizim", packSize: 400, packUnit: "g" }),
    });
    expect(fetchOff).not.toHaveBeenCalled();
  });

  it("başka hanenin ürünü görünmez; genel ürün görünür; hanenin kendi kaydı önce gelir", async () => {
    const code = ean();
    const [other] = await db.insert(schema.household).values({ name: "Komşu" }).returning();
    await db.insert(schema.product).values({ householdId: other.id, name: "Komşunun ürünü", barcode: code });
    expect(await lookupBarcode(db, seed.household.id, code, { fetchOff: offNotFound() })).toEqual({ source: "none", product: null });

    await db.insert(schema.product).values({ householdId: null, name: "Genel ürün", barcode: code, updatedAt: new Date(Date.now() + 3_600_000) });
    expect((await findLocalProduct(db, seed.household.id, code))?.name).toBe("Genel ürün");

    await db.insert(schema.product).values({ householdId: seed.household.id, name: "Bizim ürün", barcode: code });
    const res = await lookupBarcode(db, seed.household.id, code, { fetchOff: offFound() });
    expect(res).toMatchObject({ source: "local", product: { name: "Bizim ürün" } });
  });

  it("UPC-A (12 hane) ve EAN-13 yazımları eşdeğerdir", async () => {
    const short = upc();
    await db.insert(schema.product).values({ householdId: seed.household.id, name: "UPC ürünü", barcode: short });
    expect(await lookupBarcode(db, seed.household.id, `0${short}`, { fetchOff: offNotFound() })).toMatchObject({ source: "local", product: { name: "UPC ürünü" } });
  });

  it("Open Food Facts sonucu önbelleğe yazılır; ikinci arama önbellekten gelir", async () => {
    const code = ean();
    const fetchOff = offFound("Burcu Nohut");
    const first = await lookupBarcode(db, seed.household.id, code, { fetchOff });
    expect(first).toEqual({ source: "openfoodfacts", product: offProduct(code, "Burcu Nohut") });
    expect(await cacheRow(code)).toMatchObject({ found: true, payload: expect.objectContaining({ name: "Burcu Nohut", packSize: 800 }) });

    const second = await lookupBarcode(db, seed.household.id, code, { fetchOff });
    expect(second).toMatchObject({ source: "cache", product: { name: "Burcu Nohut", barcode: code } });
    expect(fetchOff).toHaveBeenCalledTimes(1);
  });

  it("bulunamadı sonucu 7 gün önbellekte tutulur, sonra yeniden sorulur", async () => {
    const code = ean();
    const now = new Date();
    const fetchOff = offNotFound();
    expect(await lookupBarcode(db, seed.household.id, code, { fetchOff, now })).toEqual({ source: "none", product: null });
    expect(await cacheRow(code)).toMatchObject({ found: false, payload: null });

    const later = new Date(now.getTime() + 6 * DAY);
    expect(await lookupBarcode(db, seed.household.id, code, { fetchOff, now: later })).toEqual({ source: "none", product: null });
    expect(fetchOff).toHaveBeenCalledTimes(1);

    const expired = new Date(now.getTime() + BARCODE_NEGATIVE_CACHE_MAX_AGE_MS + DAY);
    const refetch = offFound("Artık var");
    expect(await lookupBarcode(db, seed.household.id, code, { fetchOff: refetch, now: expired })).toMatchObject({ source: "openfoodfacts", product: { name: "Artık var" } });
    expect(refetch).toHaveBeenCalledTimes(1);
    expect(await cacheRow(code)).toMatchObject({ found: true, fetchedAt: expired });
  });

  it("Open Food Facts'e ulaşılamazsa önbelleğe yazılmaz; eski kayıt varsa o kullanılır", async () => {
    const code = ean();
    expect(await lookupBarcode(db, seed.household.id, code, { fetchOff: offDown() })).toEqual({ source: "none", product: null, error: "off_unavailable" });
    expect(await cacheRow(code)).toBeUndefined();

    const staleAt = new Date(Date.now() - 40 * DAY);
    await db.insert(schema.barcodeCache).values({ ean: code, found: true, payload: { ...offProduct(code, "Eski kayıt") } as unknown as Record<string, unknown>, fetchedAt: staleAt });
    expect(await lookupBarcode(db, seed.household.id, code, { fetchOff: offDown() })).toMatchObject({ source: "cache", product: { name: "Eski kayıt" } });
    expect((await cacheRow(code)).fetchedAt).toEqual(staleAt);

    await db.update(schema.barcodeCache).set({ found: false, payload: null }).where(eq(schema.barcodeCache.ean, code));
    expect(await lookupBarcode(db, seed.household.id, code, { fetchOff: offDown() })).toEqual({ source: "none", product: null, error: "off_unavailable" });
  });

  it("bulunan ürün 30 gün önbellekte kalır (7 günden sonra da yeniden sorulmaz)", async () => {
    const code = ean();
    const now = new Date();
    const fetchOff = offFound("Uzun ömürlü");
    await lookupBarcode(db, seed.household.id, code, { fetchOff, now });
    const later = new Date(now.getTime() + BARCODE_NEGATIVE_CACHE_MAX_AGE_MS + DAY);
    expect(await lookupBarcode(db, seed.household.id, code, { fetchOff, now: later })).toMatchObject({ source: "cache" });
    expect(fetchOff).toHaveBeenCalledTimes(1);
    expect(BARCODE_CACHE_MAX_AGE_MS).toBeGreaterThan(BARCODE_NEGATIVE_CACHE_MAX_AGE_MS);
  });

  it("kontrol hanesi tutmayan kod Open Food Facts'e sorulmaz, önbelleğe yazılmaz; yerel ürün yine bulunur", async () => {
    const good = ean();
    const bad = `${good.slice(0, -1)}${(Number(good.at(-1)) + 1) % 10}`;
    const fetchOff = offFound();
    expect(await lookupBarcode(db, seed.household.id, bad, { fetchOff })).toEqual({ source: "none", product: null });
    expect(fetchOff).not.toHaveBeenCalled();
    expect(await cacheRow(bad)).toBeUndefined();

    await db.insert(schema.product).values({ householdId: seed.household.id, name: "Elle girilmiş", barcode: bad });
    expect(await lookupBarcode(db, seed.household.id, bad, { fetchOff })).toMatchObject({ source: "local", product: { name: "Elle girilmiş" } });
    expect(fetchOff).not.toHaveBeenCalled();
  });

  it("önbellek anahtarı kanonik EAN-13; yanıttaki barkod okutulan koddur", async () => {
    const short = upc();
    const fetchOff = offFound("ABD ürünü");
    const res = await lookupBarcode(db, seed.household.id, short, { fetchOff });
    expect(fetchOff).toHaveBeenCalledWith(`0${short}`);
    expect(res).toMatchObject({ source: "openfoodfacts", product: { barcode: short, name: "ABD ürünü" } });
    expect(await cacheRow(`0${short}`)).toMatchObject({ found: true });
    expect(await lookupBarcode(db, seed.household.id, `0${short}`, { fetchOff })).toMatchObject({ source: "cache", product: { barcode: `0${short}` } });
    expect(fetchOff).toHaveBeenCalledTimes(1);
  });
});
