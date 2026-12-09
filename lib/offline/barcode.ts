/**
 * İstemci tarafı barkod arama (SPEC §5.5 adım 5, AC-TOUR-03): önce cihazdaki ürünler (anında,
 * çevrimdışı da çalışır), bulunamazsa ve bağlantı varsa `GET /api/barcode/[ean]`.
 */
import { barcodeVariants } from "@/lib/barcode/ean";
import type { BarcodeLookupResult, BarcodeProduct } from "@/lib/barcode/types";
import type { KilerOfflineDb, OfflineProduct } from "./db";

/** Cihazdaki ürünlerde barkodu arar (UPC-A/EAN-13 eşdeğerleri dahil); hanenin kendi kaydı önce. */
export async function findOfflineProduct(db: KilerOfflineDb, householdId: string, code: string): Promise<OfflineProduct | null> {
  const rows = await db.products.where("barcode").anyOf(barcodeVariants(code)).toArray();
  if (rows.length === 0) return null;
  rows.sort(
    (a, b) =>
      Number(b.householdId === householdId) - Number(a.householdId === householdId) || (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""),
  );
  return rows[0];
}

export function offlineProductToBarcode(p: OfflineProduct, code: string): BarcodeProduct {
  return {
    barcode: p.barcode ?? code,
    name: p.name,
    brand: p.brand,
    quantityText: null,
    packSize: p.packSize,
    packUnit: p.packUnit,
    imageUrl: p.imageUrl,
    categories: [],
    productId: p.id,
    catalogItemId: p.catalogItemId,
  };
}

export type ClientLookupResult = (BarcodeLookupResult & { offline?: false }) | { source: "none"; product: null; offline: true };

/**
 * Barkodu arar. Çevrimdışıysa ya da sunucuya ulaşılamazsa `offline: true` döner: arayüz ürün adını
 * elle sorar (ürün ve lot kuyruğa yazılır, bağlantı gelince gönderilir).
 */
export async function lookupBarcodeClient(
  db: KilerOfflineDb,
  householdId: string,
  code: string,
  opts: { online: boolean; fetchImpl?: typeof fetch; timeoutMs?: number },
): Promise<ClientLookupResult> {
  const local = await findOfflineProduct(db, householdId, code);
  if (local) return { source: "local", product: offlineProductToBarcode(local, code) };
  if (!opts.online) return { source: "none", product: null, offline: true };
  const fetchImpl = opts.fetchImpl ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  try {
    const res = await fetchImpl(`/api/barcode/${encodeURIComponent(code)}?hane=${encodeURIComponent(householdId)}`, {
      headers: { Accept: "application/json" },
      credentials: "same-origin",
      cache: "no-store",
      signal: AbortSignal.timeout(opts.timeoutMs ?? 8_000),
    });
    if (!res.ok) return { source: "none", product: null, offline: true };
    const body = (await res.json()) as BarcodeLookupResult;
    if (body.source === "local" && body.product?.productId && !(await db.products.get(body.product.productId))) {
      // Sunucuda olan ama bu cihaza henüz inmemiş ürün: kart başlığı için geçici kopya (sonraki senkron günceller).
      const p = body.product;
      await db.products.put({
        id: p.productId!,
        catalogItemId: p.catalogItemId ?? null,
        householdId,
        brand: p.brand,
        name: p.name ?? code,
        barcode: p.barcode,
        packSize: p.packSize,
        packUnit: p.packUnit,
        imageUrl: p.imageUrl,
        source: "manual",
        updatedAt: new Date(0).toISOString(),
      });
    }
    if (body.error === "off_unavailable") return { source: "none", product: null, offline: true };
    return body;
  } catch {
    return { source: "none", product: null, offline: true };
  }
}
