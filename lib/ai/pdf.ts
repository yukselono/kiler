/**
 * Modele gönderilmeden önce PDF denetimi (ek kütüphane yok): gerçekten PDF mi, şifreli mi, kaç sayfa. Şifreli PDF'i
 * API kabul etmez; sayfa sınırı maliyet içindir (sayfa başına en çok ~4.500 belirteç).
 *
 * Sayfa sayısı yaklaşıktır: sayfa nesneleri düz ya da sıkıştırılmış nesne akışlarında (/ObjStm) sayılır. İmzalı ve
 * sonradan değiştirilmiş dosyada aynı sayfa iki kez sayılabilir; sınır bu yüzden geniştir.
 */
import { inflateSync } from "node:zlib";
import { RECEIPT_MAX_PDF_PAGES } from "@/lib/receipt/lines";

export type PdfProblem = "not_pdf" | "encrypted" | "too_many_pages";

const PAGE = /\/Type\s*\/Page(?![A-Za-z])/g;
const ENCRYPT = /\/Encrypt\s*(?:\d+\s+\d+\s+R|<<)/;
/** Açılan nesne akışlarının toplam sınırı (küçük dosyada dev içerik gelirse durur) */
const MAX_INFLATED = 20_000_000;

export function countPdfPages(pdf: Buffer): number {
  // latin1: her bayt bir karakter, dizinler tampondaki yerle aynı
  const text = pdf.toString("latin1");
  let pages = text.match(PAGE)?.length ?? 0;
  let left = MAX_INFLATED;
  for (const m of text.matchAll(/\/Type\s*\/ObjStm/g)) {
    const start = text.indexOf("stream", m.index);
    if (start < 0) break;
    const from = start + (text.startsWith("\r\n", start + 6) ? 8 : 7);
    const end = text.indexOf("endstream", from);
    if (end < 0 || left <= 0) break;
    try {
      const body = inflateSync(pdf.subarray(from, end), { maxOutputLength: left });
      left -= body.length;
      pages += body.toString("latin1").match(PAGE)?.length ?? 0;
    } catch {
      // Başka bir sıkıştırma ya da bozuk akış: sayılamaz, model yine deneyebilir
    }
  }
  return pages;
}

export function pdfProblem(pdf: Buffer): PdfProblem | null {
  // Belirtim, başlığın ilk 1024 baytta olmasına izin verir
  if (!pdf.subarray(0, 1024).includes("%PDF-")) return "not_pdf";
  if (ENCRYPT.test(pdf.toString("latin1"))) return "encrypted";
  return countPdfPages(pdf) > RECEIPT_MAX_PDF_PAGES ? "too_many_pages" : null;
}
