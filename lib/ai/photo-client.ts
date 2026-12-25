/**
 * Tarayıcı tarafı: ürün fotoğraflarını küçültüp /api/urun-oku'ya gönderir.
 * Telefon fotoğrafları 3–12 MB olabilir; en uzun kenar 1568 px'e indirilir (etiket yazısı okunur kalır, istek
 * Vercel'in 4,5 MB gövde sınırının altında kalır) ve JPEG'e çevrilir: EXIF (konum dahil) gönderilmez.
 */
import { thrownActionMessage } from "@/lib/actions/outcome";
import type { LabelReading } from "@/lib/ai/label";
import type { LinkProduct } from "@/lib/product-link";
import type { LookupQuestion, LookupResult, MarketId } from "@/lib/receipt/lookup";
import type { ReceiptReading } from "@/lib/receipt/lines";

export const MAX_PHOTOS = 3;
const MAX_EDGE = 1568;
const THUMB_EDGE = 240;

interface Decoded {
  source: CanvasImageSource;
  width: number;
  height: number;
  close: () => void;
}

async function decode(file: Blob): Promise<Decoded> {
  try {
    const b = await createImageBitmap(file, { imageOrientation: "from-image" });
    return { source: b, width: b.width, height: b.height, close: () => b.close() };
  } catch {
    // Eski Safari: createImageBitmap bazı biçimleri açamaz; <img> ile çöz.
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => {} };
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

function draw(img: Decoded, maxEdge: number): HTMLCanvasElement {
  const scale = Math.min(1, maxEdge / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas");
  ctx.drawImage(img.source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export interface PreparedPhoto {
  id: string;
  blob: Blob;
  /** Küçük önizleme (data: URL; bellekte, temizlik gerektirmez) */
  thumb: string;
}

/** `maxEdge`: fiş gibi küçük yazılı belgeler için daha büyük (lib/receipt/lines.ts RECEIPT_MAX_EDGE). */
export async function preparePhoto(file: Blob, maxEdge: number = MAX_EDGE): Promise<PreparedPhoto> {
  const img = await decode(file);
  try {
    const big = draw(img, maxEdge);
    const blob = await new Promise<Blob>((resolve, reject) =>
      big.toBlob((b) => (b ? resolve(b) : reject(new Error("toBlob"))), "image/jpeg", 0.85),
    );
    const thumb = draw(img, THUMB_EDGE).toDataURL("image/jpeg", 0.7);
    return { id: crypto.randomUUID(), blob, thumb };
  } finally {
    img.close();
  }
}

export type PhotoReadResult = { ok: true; reading: LabelReading; remaining: number } | { ok: false; error: string };

export async function readProductPhotos(photos: readonly Blob[], householdId: string): Promise<PhotoReadResult> {
  const body = new FormData();
  photos.forEach((p, i) => body.append("foto", p, `foto-${i + 1}.jpg`));
  body.append("hane", householdId);
  try {
    const res = await fetch("/api/urun-oku", { method: "POST", body });
    const json = (await res.json().catch(() => null)) as { reading?: LabelReading; remaining?: number; error?: string } | null;
    if (!res.ok || !json?.reading) return { ok: false, error: json?.error ?? "Fotoğraf okunamadı. Bilgileri elle girebilirsiniz." };
    return { ok: true, reading: json.reading, remaining: json.remaining ?? 0 };
  } catch (err) {
    return { ok: false, error: thrownActionMessage(err, navigator.onLine) };
  }
}

export type ReceiptPhotoResult = { ok: true; reading: ReceiptReading; remaining: number } | { ok: false; error: string };

/** Fiş fotoğrafları ya da tek PDF fatura. Dosya adı kişisel bilgi taşıyabilir: sabit adla gönderilir. */
export async function readReceiptFiles(input: { photos: readonly Blob[] } | { pdf: Blob }, householdId: string): Promise<ReceiptPhotoResult> {
  const body = new FormData();
  if ("pdf" in input) body.append("pdf", input.pdf, "fatura.pdf");
  else input.photos.forEach((p, i) => body.append("foto", p, `fis-${i + 1}.jpg`));
  body.append("hane", householdId);
  try {
    const res = await fetch("/api/fis-oku", { method: "POST", body });
    const json = (await res.json().catch(() => null)) as { reading?: ReceiptReading; remaining?: number; error?: string } | null;
    if (!res.ok || !json?.reading) return { ok: false, error: json?.error ?? "Fiş okunamadı. Ürünleri elle ekleyebilirsiniz." };
    return { ok: true, reading: json.reading, remaining: json.remaining ?? 0 };
  } catch (err) {
    return { ok: false, error: thrownActionMessage(err, navigator.onLine) };
  }
}

/** Fişteki ürünleri marketin sitesinde arar (/api/fis-detay). Sonuç soru sırasıyladır. */
export async function lookupReceiptProducts(
  input: { market: MarketId; store: string | null; lines: LookupQuestion[] },
  householdId: string,
): Promise<{ ok: true; results: LookupResult[]; failed: number } | { ok: false; error: string }> {
  try {
    const res = await fetch(`/api/fis-detay?hane=${encodeURIComponent(householdId)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    const json = (await res.json().catch(() => null)) as { results?: LookupResult[]; failed?: number; error?: string } | null;
    if (!res.ok || !json?.results) return { ok: false, error: json?.error ?? "Ürünler internette aranamadı. Bu haliyle ekleyebilirsiniz." };
    return { ok: true, results: json.results, failed: json.failed ?? 0 };
  } catch (err) {
    return { ok: false, error: thrownActionMessage(err, navigator.onLine) };
  }
}

/** Yapıştırılan ürün sayfasını okur (/api/urun-baglantisi). `exclude`: eşleşmede önerilmeyecek kalem. */
export async function readLinkedProduct(url: string, householdId: string, exclude: string | null): Promise<{ ok: true; product: LinkProduct } | { ok: false; error: string }> {
  try {
    const res = await fetch(`/api/urun-baglantisi?hane=${encodeURIComponent(householdId)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url, haric: exclude }),
    });
    const json = (await res.json().catch(() => null)) as { product?: LinkProduct; error?: string } | null;
    if (!res.ok || !json?.product) return { ok: false, error: json?.error ?? "Sayfa okunamadı. Bilgileri elle yazabilirsiniz." };
    return { ok: true, product: json.product };
  } catch (err) {
    return { ok: false, error: thrownActionMessage(err, navigator.onLine) };
  }
}
