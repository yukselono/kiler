/**
 * Barkod (EAN/UPC/GTIN) yardımcıları — saf, istemci ve sunucu ortak.
 */

/** Elle girilen barkodu temizler: boşluk ve tire atılır; 8–14 rakam değilse null. */
export function normalizeEanInput(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  const compact = String(raw).trim().replace(/[\s-]+/g, "");
  return /^\d{8,14}$/.test(compact) ? compact : null;
}

/** GTIN kontrol hanesi (EAN-8, UPC-A, EAN-13, GTIN-14): mod 10, sağdan 3-1 ağırlık. */
export function isValidGtinChecksum(code: string): boolean {
  if (!/^\d{8,14}$/.test(code)) return false;
  const digits = code.split("").map(Number);
  const check = digits.pop() as number;
  let sum = 0;
  for (let i = digits.length - 1, w = 3; i >= 0; i--, w = w === 3 ? 1 : 3) sum += digits[i] * w;
  return (10 - (sum % 10)) % 10 === check;
}

/**
 * Önbellek anahtarı için tek biçim: 12 haneli UPC-A → başına 0 (EAN-13), başı 0 olan 14 haneli
 * GTIN → 13 hane. Open Food Facts da kodları böyle saklar.
 */
export function canonicalEan(code: string): string {
  if (code.length === 12) return `0${code}`;
  if (code.length === 14 && code.startsWith("0")) return code.slice(1);
  return code;
}

/** Yerel ürün tablosunda aranacak eşdeğer yazımlar (UPC-A ↔ EAN-13). */
export function barcodeVariants(code: string): string[] {
  const canonical = canonicalEan(code);
  const out = new Set([code, canonical]);
  if (canonical.length === 13 && canonical.startsWith("0")) out.add(canonical.slice(1));
  return [...out];
}
