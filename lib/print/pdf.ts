/**
 * pdfmake ile PDF üretimi (yalnızca sunucu): kağıt yedekler ve QR etiketleri. Ağ ve dosya erişimi kapalıdır; Roboto yazı
 * tipi (Türkçe karakterleri içerir) pdfmake'in koda gömülü kopyasından gelir.
 *
 * pdfmake bilerek `serverExternalPackages`te değildir. Alt paketi fontkit 3 yalnızca ES modülüdür ve Vercel'in çalışma
 * ortamı onu `require` ile yükletmez (ERR_REQUIRE_ESM); uygulamayla birlikte derlenince sorun kalmaz. Yazı tipi dosyaları
 * da dağıtım paketine girmediği için diskten okunmaz.
 */
import type { TDocumentDefinitions } from "pdfmake/interfaces";

const FONT = "Roboto";
const FONT_FILES = { normal: "Roboto-Regular.ttf", bold: "Roboto-Medium.ttf", italics: "Roboto-Italic.ttf", bolditalics: "Roboto-MediumItalic.ttf" };

/** Kullanılan pdfmake örneğinin (CommonJS tekil nesne) en küçük arayüzü. */
interface PdfMake {
  setFonts(fonts: Record<string, Record<string, Buffer>>): void;
  setUrlAccessPolicy(callback: (url: string) => boolean): void;
  setLocalAccessPolicy(callback: (path: string) => boolean): void;
  createPdf(doc: TDocumentDefinitions): { getBuffer(): Promise<Buffer> };
}

function unwrapDefault<T>(mod: unknown): T {
  const m = mod as { default?: unknown };
  return (m && typeof m === "object" && "default" in m && m.default ? m.default : mod) as T;
}

let ready: Promise<PdfMake> | null = null;

function loadPdfMake(): Promise<PdfMake> {
  ready ??= (async () => {
    const [pdfmake, embedded] = await Promise.all([
      import("pdfmake").then((m) => unwrapDefault<PdfMake>(m)),
      import("pdfmake/build/vfs_fonts.js").then((m) => unwrapDefault<Record<string, string>>(m)),
    ]);
    pdfmake.setFonts({ [FONT]: Object.fromEntries(Object.entries(FONT_FILES).map(([style, file]) => [style, Buffer.from(embedded[file], "base64")])) });
    // Belge yalnızca kendi ürettiğimiz içerikten oluşur: ne ağ ne yerel dosya
    pdfmake.setUrlAccessPolicy(() => false);
    pdfmake.setLocalAccessPolicy(() => false);
    return pdfmake;
  })().catch((e: unknown) => {
    ready = null;
    throw e;
  });
  return ready;
}

export async function renderPdf(doc: TDocumentDefinitions): Promise<Buffer> {
  const pdfmake = await loadPdfMake();
  return pdfmake.createPdf(doc).getBuffer();
}
