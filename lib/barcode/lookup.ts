/**
 * Barkod arama (sunucu; SPEC §5.5 adım 5, §12 `GET /api/barcode/:ean`):
 *   1) hanenin kendi `product` kayıtları (ve genel ürünler),
 *   2) `barcode_cache` (bulunan ürün 30 gün, "bulunamadı" sonucu 7 gün taze sayılır; sonra yeniden sorulur),
 *   3) Open Food Facts → sonuç `barcode_cache`'e yazılır.
 * Kontrol hanesi tutmayan barkod yalnızca yerelde aranır: Open Food Facts'e sorulmaz, önbelleğe yazılmaz.
 * Next.js'e bağlı değildir (testler PGlite ve sahte fetch ile çağırır); yalnızca sunucudan kullanın.
 */
import { and, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { barcodeCache, product } from "@/lib/db/schema";
import { barcodeVariants, canonicalEan, isValidGtinChecksum } from "./ean";
import { fetchOffProduct, type OffFetchResult } from "./openfoodfacts";
import type { BarcodeLookupResult, BarcodeProduct } from "./types";

export const BARCODE_CACHE_MAX_AGE_MS = 30 * 86_400_000;
/** "Bulunamadı" sonucu daha kısa saklanır: ürün sonradan Open Food Facts'e eklenebilir. */
export const BARCODE_NEGATIVE_CACHE_MAX_AGE_MS = 7 * 86_400_000;

export interface LookupDeps {
  fetchOff?: (ean: string) => Promise<OffFetchResult>;
  now?: Date;
}

export async function findLocalProduct(db: Db, householdId: string, code: string): Promise<BarcodeProduct | null> {
  const [row] = await db
    .select()
    .from(product)
    .where(
      and(
        inArray(product.barcode, barcodeVariants(code)),
        or(eq(product.householdId, householdId), isNull(product.householdId)),
      ),
    )
    // Önce hanenin kendi kaydı, sonra en yeni.
    .orderBy(sql`(${product.householdId} is null)`, desc(product.updatedAt))
    .limit(1);
  if (!row) return null;
  return {
    barcode: row.barcode ?? code,
    name: row.name,
    brand: row.brand,
    quantityText: null,
    packSize: row.packSize,
    packUnit: row.packUnit,
    imageUrl: row.imageUrl,
    categories: [],
    kcalPerPack: row.kcalPerPack,
    valveType: row.valveType,
    productId: row.id,
    catalogItemId: row.catalogItemId,
  };
}

export async function lookupBarcode(db: Db, householdId: string, code: string, deps: LookupDeps = {}): Promise<BarcodeLookupResult> {
  const now = deps.now ?? new Date();

  const local = await findLocalProduct(db, householdId, code);
  if (local) return { source: "local", product: local };
  // Hatalı okunmuş ya da uydurma kod: dış servise gitme, önbelleği doldurma.
  if (!isValidGtinChecksum(code)) return { source: "none", product: null };

  const key = canonicalEan(code);
  const [cached] = await db.select().from(barcodeCache).where(eq(barcodeCache.ean, key));
  const maxAge = cached?.found ? BARCODE_CACHE_MAX_AGE_MS : BARCODE_NEGATIVE_CACHE_MAX_AGE_MS;
  if (cached && now.getTime() - cached.fetchedAt.getTime() < maxAge) {
    const p = cached.found ? (cached.payload as unknown as BarcodeProduct | null) : null;
    return p ? { source: "cache", product: { ...p, barcode: code } } : { source: "none", product: null };
  }

  const fetchOff = deps.fetchOff ?? ((ean: string) => fetchOffProduct(ean));
  const off = await fetchOff(key);
  if (off.status === "error") {
    // Geçici sorun: önbelleğe yazma; eski önbellek varsa onu kullan.
    const stale = cached?.found ? (cached.payload as unknown as BarcodeProduct | null) : null;
    if (stale) return { source: "cache", product: { ...stale, barcode: code } };
    return { source: "none", product: null, error: "off_unavailable" };
  }
  const found = off.status === "found";
  const payload = found ? (off.product as unknown as Record<string, unknown>) : null;
  await db
    .insert(barcodeCache)
    .values({ ean: key, found, payload, fetchedAt: now })
    .onConflictDoUpdate({ target: barcodeCache.ean, set: { found, payload, fetchedAt: now } });
  return found ? { source: "openfoodfacts", product: { ...off.product, barcode: code } } : { source: "none", product: null };
}
