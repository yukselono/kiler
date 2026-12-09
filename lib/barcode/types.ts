/**
 * Barkod arama sonucu (GET /api/barcode/[ean]) — istemci ve sunucu ortak tipler.
 */

export type BarcodeSource = "local" | "cache" | "openfoodfacts" | "none";

export interface BarcodeProduct {
  barcode: string;
  name: string | null;
  brand: string | null;
  /** Ambalajdaki miktar metni ("6 x 1 L") */
  quantityText: string | null;
  packSize: number | null;
  packUnit: string | null;
  imageUrl: string | null;
  /** Open Food Facts kategori etiketleri ("en:canned-tunas"): katalog kalemi önerisi için */
  categories: string[];
  /** Paket kalorisi (kcal; Open Food Facts besin değerinden ya da ürün kaydından). Eski önbellek kayıtlarında yok. */
  kcalPerPack?: number | null;
  /** Gaz kartuşu valf tipi (yalnızca `local` ürün kaydında) */
  valveType?: string | null;
  /** Yalnızca `local`: hanenin (ya da genel) ürün kaydı */
  productId?: string;
  catalogItemId?: string | null;
}

export interface BarcodeLookupResult {
  source: BarcodeSource;
  product: BarcodeProduct | null;
  /** Open Food Facts'e ulaşılamadı (zaman aşımı vb.): sonuç önbelleğe yazılmadı */
  error?: "off_unavailable";
}
