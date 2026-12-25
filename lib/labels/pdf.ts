/**
 * Konum QR etiketleri (SPEC §5.2): A4 PDF, 2 × 6 etiket ızgarası (yaklaşık 95 × 46 mm). Her etikette konum adı,
 * `${APP_URL}/q/${qrToken}` adresinin QR kodu ve küçük "Kiler" yazısı bulunur.
 *
 * Yalnızca sunucuda çalışır; çizim ve yazı tipi lib/print/pdf.ts'tedir.
 */
import type { Content, TDocumentDefinitions } from "pdfmake/interfaces";
import { qrSvg } from "@/lib/labels/qr";
import { renderPdf } from "@/lib/print/pdf";

export interface LocationLabel {
  name: string;
  /** QR'a yazılacak tam adres */
  url: string;
}

export interface LabelSheetOptions {
  /** Etiketin altındaki küçük yazıda (birden çok hane için ayırt edici) */
  householdName?: string;
}

const mm = (v: number) => (v * 72) / 25.4;
const A4 = { width: 595.28, height: 841.89 };
const MARGIN = mm(10);
export const LABEL_COLS = 2;
export const LABEL_ROWS = 6;
export const LABELS_PER_PAGE = LABEL_COLS * LABEL_ROWS;

const FONT = "Roboto";

function nameFontSize(name: string): number {
  const len = [...name].length;
  return len <= 18 ? 16 : len <= 32 ? 13 : 11;
}

function truncate(s: string, max: number): string {
  const chars = [...s.trim()];
  return chars.length <= max ? chars.join("") : `${chars.slice(0, max - 1).join("")}…`;
}

type LabelDocument = TDocumentDefinitions & { language?: string };

/** Etiket sayfalarının pdfmake belge tanımı (saf fonksiyon, testlerde de kullanılır). */
export function buildLabelDocument(labels: LocationLabel[], opts: LabelSheetOptions = {}): LabelDocument {
  const cellW = (A4.width - 2 * MARGIN) / LABEL_COLS;
  const cellH = (A4.height - 2 * MARGIN) / LABEL_ROWS;
  const pad = mm(3);
  const qrSize = cellH - 2 * pad;
  const textX = pad + qrSize + mm(2);
  const textW = cellW - textX - pad;
  const household = opts.householdName?.trim() ? truncate(opts.householdName, 28) : null;

  const content: Content[] = [];
  labels.forEach((label, i) => {
    const idx = i % LABELS_PER_PAGE;
    if (i > 0 && idx === 0) content.push({ text: "", pageBreak: "before" });
    const x = MARGIN + (idx % LABEL_COLS) * cellW;
    const y = MARGIN + Math.floor(idx / LABEL_COLS) * cellH;
    const name = truncate(label.name, 80);

    // Kesim çizgisi
    content.push({
      canvas: [
        {
          type: "rect",
          x: 0,
          y: 0,
          w: cellW,
          h: cellH,
          lineWidth: 0.5,
          lineColor: "#9a9a9a",
          dash: { length: 3, space: 3 },
        },
      ],
      absolutePosition: { x, y },
    });
    content.push({ svg: qrSvg(label.url).svg, width: qrSize, absolutePosition: { x: x + pad, y: y + pad } });
    // Genişlik sınırı yalnızca sütun içinde uygulanır (mutlak konumlu metin kendiliğinden kaydırılmaz)
    content.push({
      columns: [{ width: textW, text: name, fontSize: nameFontSize(name), bold: true, lineHeight: 1.1 }],
      absolutePosition: { x: x + textX, y: y + pad + mm(3) },
    });
    content.push({
      columns: [
        {
          width: textW,
          text: [{ text: "Kiler", bold: true }, household ? `  ·  ${household}` : ""],
          fontSize: 8,
          color: "#555555",
        },
      ],
      absolutePosition: { x: x + textX, y: y + cellH - pad - 10 },
    });
  });

  return {
    pageSize: "A4",
    pageMargins: [MARGIN, MARGIN, MARGIN, MARGIN],
    info: { title: "Kiler — Konum etiketleri", author: "Kiler", creator: "Kiler" },
    language: "tr-TR",
    defaultStyle: { font: FONT },
    content,
    footer: (currentPage: number, pageCount: number) => ({
      text: `Kesik çizgilerden kesip yapıştırın. Telefon kamerasıyla okutun; konum giriş yaptıktan sonra açılır. QR yenilenirse eski etiket çalışmaz.   ${currentPage}/${pageCount}`,
      fontSize: 7,
      color: "#6b6b6b",
      alignment: "center",
      margin: [MARGIN, mm(3), MARGIN, 0],
    }),
  };
}

export async function renderLabelsPdf(labels: LocationLabel[], opts: LabelSheetOptions = {}): Promise<Buffer> {
  return renderPdf(buildLabelDocument(labels, opts));
}

/** QR'a yazılacak adres. */
export function locationQrUrl(appUrl: string, qrToken: string): string {
  return `${appUrl.replace(/\/$/, "")}/q/${encodeURIComponent(qrToken)}`;
}
